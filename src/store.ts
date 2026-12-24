import RNFS from 'react-native-fs';
import { OPSQLiteVectorStore } from '@react-native-rag/op-sqlite';
import {
  RecursiveCharacterTextSplitter,
} from 'react-native-rag';
import { LlamaEmbeddings } from './embeddings';
import { databaseName, countVectors } from './database';
import { cancelled, paths, removeIfPresent, selectFile } from './local';
import { type Passage } from './rag';
import { ensureKeywordIndex, hybridSearch } from './hybrid';

type LegacyPassage = Passage & { vector: number[] };

async function legacyIndex(): Promise<LegacyPassage[]> {
  if (!(await RNFS.exists(paths.index))) return [];
  return JSON.parse(
    await RNFS.readFile(paths.index, 'utf8'),
  ) as LegacyPassage[];
}

async function withStore<T>(
  task: (
    store: OPSQLiteVectorStore,
    embeddings: LlamaEmbeddings,
    keywordReady: boolean,
  ) => Promise<T>,
): Promise<T> {
  const embeddings = new LlamaEmbeddings();
  const store = new OPSQLiteVectorStore({ name: databaseName, embeddings });
  try {
    await store.load();
    const keywordReady = await ensureKeywordIndex(store);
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
    return await task(store, embeddings, keywordReady);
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
      await RNFS.writeFile(paths.pendingDocument, documentId, 'utf8');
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
        await removeIfPresent(paths.pendingDocument);
        throw error;
      }
      await removeIfPresent(paths.pendingDocument);
      return added.length;
    });
  } finally {
    if (await RNFS.exists(file.path))
      await RNFS.unlink(file.path).catch(() => {});
  }
}

export async function findPassages(question: string): Promise<Passage[]> {
  if (!(await libraryCount())) return [];
  return withStore((store, embeddings, keywordReady) =>
    hybridSearch(store, embeddings, question, keywordReady),
  );
}

export async function listDocumentSources(): Promise<
  { name: string; count: number }[]
> {
  const { open } = await import('@op-engineering/op-sqlite');
  const db = open({ name: databaseName });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vectors'",
    );
    if (!tables.rows.length) return [];
    const result = await db.execute(
      `SELECT json_extract(metadata, '$.source') AS src, COUNT(*) AS cnt
       FROM vectors
       GROUP BY SUBSTR(src, 1, INSTR(src, ' · ') - 1)
       ORDER BY cnt DESC`,
    );
    const groups = new Map<string, number>();
    for (const row of result.rows as any[]) {
      const src = String(row.src || '');
      const docName = src.includes(' · ') ? src.slice(0, src.indexOf(' · ')) : src;
      groups.set(docName, (groups.get(docName) ?? 0) + 1);
    }
    return Array.from(groups, ([name, count]) => ({ name, count }));
  } finally {
    db.close();
  }
}

export async function getDocumentPassages(
  docName: string,
): Promise<Passage[]> {
  const { open } = await import('@op-engineering/op-sqlite');
  const db = open({ name: databaseName });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vectors'",
    );
    if (!tables.rows.length) return [];
    const result = await db.execute(
      `SELECT document, json_extract(metadata, '$.source') AS src
       FROM vectors
       WHERE json_extract(metadata, '$.source') LIKE ? || ' · %'
          OR json_extract(metadata, '$.source') = ?
       ORDER BY id ASC`,
      [docName, docName],
    );
    return (result.rows as any[]).map((row, i) => ({
      id: String(i),
      source: String(row.src || docName),
      text: String(row.document || ''),
    }));
  } finally {
    db.close();
  }
}

export { cancelled };
