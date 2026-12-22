import RNFS from 'react-native-fs';
import { OPSQLiteVectorStore } from '@react-native-rag/op-sqlite';
import {
  RecursiveCharacterTextSplitter,
  type QueryResult,
} from 'react-native-rag';
import { LlamaEmbeddings } from './embeddings';
import { databaseName, countVectors } from './database';
import { cancelled, paths, selectFile } from './local';
import { type Passage } from './rag';

type LegacyPassage = Passage & { vector: number[] };

async function legacyIndex(): Promise<LegacyPassage[]> {
  if (!(await RNFS.exists(paths.index))) return [];
  return JSON.parse(
    await RNFS.readFile(paths.index, 'utf8'),
  ) as LegacyPassage[];
}

async function withStore<T>(
  task: (store: OPSQLiteVectorStore) => Promise<T>,
): Promise<T> {
  const embeddings = new LlamaEmbeddings();
  const store = new OPSQLiteVectorStore({ name: databaseName, embeddings });
  try {
    await store.load();
    // Preserve the original JSON library on the first use of the new store.
    const legacy = await legacyIndex();
    for (const p of legacy) {
      const id = 'legacy-' + p.id;
      const existing = await store.db.execute(
        'SELECT id FROM vectors WHERE id = ?',
        [id],
      );
      if (!existing.rows.length) {
        await store.add({
          id,
          document: p.text,
          embedding: p.vector,
          metadata: { source: p.source },
        });
      }
    }
    if (legacy.length && (await RNFS.exists(paths.index)))
      await RNFS.unlink(paths.index);
    return await task(store);
  } finally {
    await embeddings.unload();
    store.db.close();
  }
}

export async function libraryCount(): Promise<number> {
  const count = await countVectors();
  const legacy = await legacyIndex();
  // A partially migrated index can contain the same passages in both stores.
  if (!legacy.length) return count;
  return Math.max(count, legacy.length);
}

export async function indexDocument(): Promise<number> {
  const file = await selectFile();
  try {
    if (!/\.(txt|md|csv)$/i.test(file.name))
      throw new Error('Choose a TXT, Markdown or CSV file.');
    const stat = await RNFS.stat(file.path);
    if (Number(stat.size) > 2_000_000)
      throw new Error('Documents must be under 2 MB.');
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 900,
      chunkOverlap: 150,
    });
    const chunks = await splitter.splitText(
      await RNFS.readFile(file.path, 'utf8'),
    );
    if (!chunks.length) throw new Error('The document is empty.');
    return await withStore(async store => {
      const documentId = Date.now().toString();
      const added: string[] = [];
      try {
        for (let i = 0; i < chunks.length; i++) {
          added.push(
            await store.add({
              document: chunks[i],
              metadata: { source: `${file.name} · ${i + 1}`, documentId },
            }),
          );
        }
      } catch (error) {
        const ids = new Set(added);
        await store.delete({ predicate: p => ids.has(p.id) });
        throw error;
      }
      return added.length;
    });
  } finally {
    if (await RNFS.exists(file.path))
      await RNFS.unlink(file.path).catch(() => {});
  }
}

export function passageFromResult(result: QueryResult): Passage {
  return {
    id: result.id,
    text: result.document ?? '',
    source: String(result.metadata?.source ?? 'Document'),
  };
}

export async function findPassages(question: string): Promise<Passage[]> {
  if (!(await libraryCount())) return [];
  return withStore(async store =>
    (await store.query({ queryText: question, nResults: 4 })).map(
      passageFromResult,
    ),
  );
}

export { cancelled };
