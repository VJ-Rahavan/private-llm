import {
  pick,
  keepLocalCopy,
  types,
  isErrorWithCode,
  errorCodes,
} from '@react-native-documents/picker';
import RNFS from 'react-native-fs';
import { initLlama } from 'llama.rn';
import { chunkText, Passage, retrieve } from './rag';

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
    if (kind === 'embedding' && (await RNFS.exists(paths.index)))
      await RNFS.unlink(paths.index);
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

export async function readIndex(): Promise<Passage[]> {
  if (!(await RNFS.exists(paths.index))) return [];
  return JSON.parse(await RNFS.readFile(paths.index, 'utf8')) as Passage[];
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

async function embed(model: Context, text: string, task: 'document' | 'query') {
  const name = (await RNFS.exists(paths.embeddingMeta))
    ? await RNFS.readFile(paths.embeddingMeta, 'utf8')
    : '';
  const prefix = /nomic/i.test(name)
    ? task === 'document'
      ? 'search_document: '
      : 'search_query: '
    : '';
  return model.embedding(prefix + text);
}

export async function indexDocument(): Promise<number> {
  const file = await selectFile();
  let model: Context | undefined;
  try {
    if (!/\.(txt|md|csv)$/i.test(file.name))
      throw new Error('Choose a TXT, Markdown or CSV file.');
    const stat = await RNFS.stat(file.path);
    if (Number(stat.size) > 2_000_000)
      throw new Error('Documents must be under 2 MB.');
    const chunks = chunkText(await RNFS.readFile(file.path, 'utf8'));
    if (!chunks.length) throw new Error('The document is empty.');
    model = await openModel('embedding');
    const additions: Passage[] = [];
    const batch = Date.now().toString();
    for (let i = 0; i < chunks.length; i++) {
      const { embedding } = await embed(model, chunks[i], 'document');
      if (!embedding.length)
        throw new Error('The model returned an empty embedding.');
      additions.push({
        id: `${batch}-${i}`,
        source: `${file.name} · ${i + 1}`,
        text: chunks[i],
        vector: embedding,
      });
    }
    const previous = await readIndex();
    await RNFS.writeFile(
      paths.index + '.tmp',
      JSON.stringify([...previous, ...additions]),
      'utf8',
    );
    if (await RNFS.exists(paths.index)) await RNFS.unlink(paths.index);
    await RNFS.moveFile(paths.index + '.tmp', paths.index);
    return additions.length;
  } finally {
    if (model) await model.release();
    if (await RNFS.exists(file.path))
      await RNFS.unlink(file.path).catch(() => {});
  }
}

export async function findPassages(question: string): Promise<Passage[]> {
  const passages = await readIndex();
  if (!passages.length) return [];
  const model = await openModel('embedding');
  try {
    const { embedding } = await embed(model, question, 'query');
    return retrieve(embedding, passages);
  } finally {
    await model.release();
  }
}
