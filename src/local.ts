import {
  pick,
  keepLocalCopy,
  types,
  isErrorWithCode,
  errorCodes,
} from '@react-native-documents/picker';
import RNFS from 'react-native-fs';
import { initLlama } from 'llama.rn';
import { clearVectorData } from './database';

export const paths = {
  chat: `${RNFS.DocumentDirectoryPath}/chat.gguf`,
  embedding: `${RNFS.DocumentDirectoryPath}/embedding.gguf`,
  index: `${RNFS.DocumentDirectoryPath}/passages.json`,
  embeddingMeta: `${RNFS.DocumentDirectoryPath}/embedding-name.txt`,
};
export type ModelKind = 'chat' | 'embedding';
export type Context = Awaited<ReturnType<typeof initLlama>>;

export function cancelled(error: unknown) {
  return isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED;
}

export async function selectFile() {
  const [file] = await pick({ type: [types.allFiles] });
  if (!file?.name) throw new Error('The selected file has no name.');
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

export async function importModel(kind: ModelKind) {
  const file = await selectFile();
  try {
    if (!file.name.toLowerCase().endsWith('.gguf'))
      throw new Error('Choose a GGUF file.');
    const staging = paths[kind] + '.new';
    if (await RNFS.exists(staging)) await RNFS.unlink(staging);
    await RNFS.copyFile(file.path, staging);
    // An embedding replacement invalidates every stored vector.
    if (kind === 'embedding') {
      await clearVectorData();
      if (await RNFS.exists(paths.index)) await RNFS.unlink(paths.index);
    }
    if (await RNFS.exists(paths[kind])) await RNFS.unlink(paths[kind]);
    await RNFS.moveFile(staging, paths[kind]);
    if (kind === 'embedding')
      await RNFS.writeFile(paths.embeddingMeta, file.name, 'utf8');
    return file.name;
  } finally {
    if (await RNFS.exists(file.path))
      await RNFS.unlink(file.path).catch(() => {});
  }
}

export async function openModel(kind: ModelKind): Promise<Context> {
  if (!(await RNFS.exists(paths[kind])))
    throw new Error(`Import a ${kind} GGUF model first.`);
  return initLlama({
    model: paths[kind],
    n_ctx: kind === 'chat' ? 4096 : 512,
    n_gpu_layers: 0,
    embedding: kind === 'embedding',
    ...(kind === 'embedding' ? { pooling_type: 'mean' as const } : {}),
  });
}
