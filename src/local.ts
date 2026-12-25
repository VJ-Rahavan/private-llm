import {
  pick,
  keepLocalCopy,
  types,
  isErrorWithCode,
  errorCodes,
} from '@react-native-documents/picker';
import RNFS from 'react-native-fs';
import { initLlama } from 'llama.rn';
import { starterModels } from './catalog';
import { clearVectorData, deleteDocumentVectors } from './database';
import {
  formatBytes,
  HEADER_LENGTH,
  headerProblem,
  isLoadFailure,
  ModelError,
} from './modelErrors';

export const paths = {
  chat: `${RNFS.DocumentDirectoryPath}/chat.gguf`,
  embedding: `${RNFS.DocumentDirectoryPath}/embedding.gguf`,
  index: `${RNFS.DocumentDirectoryPath}/passages.json`,
  chatMeta: `${RNFS.DocumentDirectoryPath}/chat-name.txt`,
  embeddingMeta: `${RNFS.DocumentDirectoryPath}/embedding-name.txt`,
  pendingDocument: `${RNFS.DocumentDirectoryPath}/pending-document.txt`,
};
export type ModelKind = 'chat' | 'embedding';
const modelKinds: ModelKind[] = ['chat', 'embedding'];
const contextSizes: Record<ModelKind, number[]> = {
  chat: [4096, 2048],
  embedding: [512],
};
const metaPaths: Record<ModelKind, string> = {
  chat: paths.chatMeta,
  embedding: paths.embeddingMeta,
};
const STORAGE_MARGIN = 100_000_000;
const PROGRESS_INTERVAL = 500;
const STALLED_AFTER = 60_000;
const LONGEST_DOWNLOAD = 24 * 60 * 60 * 1000;

class DownloadCancelled extends Error {}
let stopActiveDownload: (() => void) | null = null;

export type InstalledModel = { name: string; size: number };
export type Context = Awaited<ReturnType<typeof initLlama>>;

export function cancelled(error: unknown) {
  return (
    error instanceof DownloadCancelled ||
    (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED)
  );
}

export async function selectFile() {
  const [file] = await pick({ type: [types.allFiles] });
  if (!file?.name) throw new Error('The selected file has no name.');
  await requireFreeSpace(file.size ?? 0);
  const [copy] = await keepLocalCopy({
    destination: 'cachesDirectory',
    files: [{ uri: file.uri, fileName: file.name }],
  });
  if (copy.status !== 'success') throw new Error(copy.copyError);
  return {
    name: file.name,
    path: decodeURI(copy.localUri.replace(/^file:\/\//, '')),
  };
}

async function requireFreeSpace(size: number) {
  const { freeSpace } = await RNFS.getFSInfo();
  const needed = size + STORAGE_MARGIN;
  if (freeSpace < needed)
    throw new Error(
      `Not enough storage. This import needs ${formatBytes(
        needed,
      )} free, but only ${formatBytes(freeSpace)} is available.`,
    );
}

export async function removeIfPresent(path: string) {
  if (await RNFS.exists(path)) await RNFS.unlink(path);
}

function stagingPaths(kind: ModelKind) {
  return {
    download: `${paths[kind]}.download`,
    unverified: `${paths[kind]}.unverified`,
    verified: `${paths[kind]}.verified`,
    name: `${paths[kind]}.name`,
    abandoned: `${paths[kind]}.new`,
  };
}

async function requireValidHeader(path: string) {
  const { size } = await RNFS.stat(path);
  const header =
    Number(size) < HEADER_LENGTH
      ? ''
      : await RNFS.read(path, HEADER_LENGTH, 0, 'ascii');
  const problem = headerProblem(header);
  if (problem) throw new ModelError(problem);
}

async function installVerifiedModel(kind: ModelKind): Promise<string> {
  const staging = stagingPaths(kind);
  const name = await RNFS.readFile(staging.name, 'utf8');
  if (kind === 'embedding') {
    await clearVectorData();
    await removeIfPresent(paths.index);
  }
  await RNFS.writeFile(metaPaths[kind], name, 'utf8');
  await removeIfPresent(paths[kind]);
  await RNFS.moveFile(staging.verified, paths[kind]);
  await removeIfPresent(staging.name);
  return name;
}

async function installFile(kind: ModelKind, path: string, name: string) {
  const staging = stagingPaths(kind);
  try {
    await requireValidHeader(path);
    await removeIfPresent(staging.unverified);
    await removeIfPresent(staging.verified);
    await RNFS.moveFile(path, staging.unverified);
    const trial = await loadContext(kind, staging.unverified);
    await trial.release();
    await RNFS.writeFile(staging.name, name, 'utf8');
    await RNFS.moveFile(staging.unverified, staging.verified);
    return await installVerifiedModel(kind);
  } finally {
    await removeIfPresent(staging.unverified).catch(() => {});
    await removeIfPresent(path).catch(() => {});
  }
}

export async function importModel(kind: ModelKind) {
  const file = await selectFile();
  if (!file.name.toLowerCase().endsWith('.gguf')) {
    await removeIfPresent(file.path);
    throw new Error('Choose a GGUF file.');
  }
  return installFile(kind, file.path, file.name);
}

export function cancelDownload() {
  stopActiveDownload?.();
}

async function fetchFile(
  url: string,
  toFile: string,
  size: number,
  onProgress: (fraction: number) => void,
) {
  let abandon: (error: Error) => void = () => {};
  const abandoned = new Promise<never>((_, reject) => {
    abandon = reject;
  });
  const { jobId, promise } = RNFS.downloadFile({
    fromUrl: url,
    toFile,
    cacheable: false,
    progressInterval: PROGRESS_INTERVAL,
    connectionTimeout: STALLED_AFTER,
    readTimeout: STALLED_AFTER,
    backgroundTimeout: LONGEST_DOWNLOAD,
    begin: () => {},
    progress: ({ bytesWritten }) =>
      onProgress(Math.min(bytesWritten / size, 1)),
    resumable: () =>
      abandon(new Error('The download was interrupted. Try again.')),
  });
  stopActiveDownload = () => {
    abandon(new DownloadCancelled('Download cancelled.'));
    RNFS.stopDownload(jobId);
  };
  try {
    const { statusCode } = await Promise.race([promise, abandoned]);
    if (statusCode !== 200)
      throw new Error(
        `The download server returned an error (${statusCode}). Try again later.`,
      );
  } finally {
    stopActiveDownload = null;
  }
  if (Number((await RNFS.stat(toFile)).size) !== size)
    throw new Error('The download is incomplete. Try again.');
}

export async function downloadModel(
  kind: ModelKind,
  onProgress: (fraction: number) => void,
  onVerifying: () => void,
): Promise<string> {
  const { url, size, fileName } = starterModels[kind];
  const { download } = stagingPaths(kind);
  await removeIfPresent(download);
  await requireFreeSpace(size);
  try {
    await fetchFile(url, download, size, onProgress);
  } catch (error) {
    await removeIfPresent(download).catch(() => {});
    throw error;
  }
  onVerifying();
  return installFile(kind, download, fileName);
}

export async function installedModel(
  kind: ModelKind,
): Promise<InstalledModel | null> {
  if (!(await RNFS.exists(paths[kind]))) return null;
  const { size } = await RNFS.stat(paths[kind]);
  const name = (await RNFS.exists(metaPaths[kind]))
    ? await RNFS.readFile(metaPaths[kind], 'utf8')
    : 'Imported model';
  return { name, size: Number(size) };
}

export async function removeModel(kind: ModelKind): Promise<void> {
  await removeIfPresent(paths[kind]);
  await removeIfPresent(metaPaths[kind]);
}

async function recoverModel(kind: ModelKind): Promise<string | null> {
  const staging = stagingPaths(kind);
  await removeIfPresent(staging.abandoned);
  if (await RNFS.exists(staging.verified)) {
    const name = await installVerifiedModel(kind);
    return `Finished importing ${name} after an interruption.`;
  }
  await removeIfPresent(staging.name);
  if (await RNFS.exists(staging.download)) {
    await RNFS.unlink(staging.download);
    return `The ${kind} model download was interrupted. Start it again.`;
  }
  if (await RNFS.exists(staging.unverified)) {
    await RNFS.unlink(staging.unverified);
    return (
      `The last ${kind} model import was interrupted. ` +
      'If the app closed by itself, the model may be too large for this device.'
    );
  }
  return null;
}

async function recoverDocument(): Promise<string | null> {
  if (!(await RNFS.exists(paths.pendingDocument))) return null;
  const documentId = await RNFS.readFile(paths.pendingDocument, 'utf8');
  const removed = await deleteDocumentVectors(documentId);
  await RNFS.unlink(paths.pendingDocument);
  return removed
    ? 'The last document import was interrupted. Add the document again.'
    : null;
}

export async function recoverInterruptedImports(): Promise<string[]> {
  const notices: string[] = [];
  const steps = [
    ...modelKinds.map(kind => () => recoverModel(kind)),
    recoverDocument,
  ];
  for (const step of steps) {
    try {
      const notice = await step();
      if (notice) notices.push(notice);
    } catch (error) {
      console.warn('Could not recover an interrupted import.', error);
      notices.push(
        'An interrupted import could not be cleaned up. Restart the app to try again.',
      );
    }
  }
  return notices;
}

async function loadContext(kind: ModelKind, path: string): Promise<Context> {
  for (const n_ctx of contextSizes[kind]) {
    try {
      return await initLlama({
        model: path,
        n_ctx,
        n_gpu_layers: 0,
        embedding: kind === 'embedding',
        ...(kind === 'embedding' ? { pooling_type: 'mean' as const } : {}),
      });
    } catch (error) {
      if (!isLoadFailure(error)) throw error;
    }
  }
  throw new ModelError(
    `The ${kind} model could not be loaded. The file may be damaged or unsupported, ` +
      'or the device may be low on memory. Close other apps and try again, or import a smaller model.',
  );
}

export async function openModel(kind: ModelKind): Promise<Context> {
  if (!(await RNFS.exists(paths[kind])))
    throw new Error(`Import a ${kind} GGUF model first.`);
  await requireValidHeader(paths[kind]);
  return loadContext(kind, paths[kind]);
}
