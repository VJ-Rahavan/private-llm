import RNFS from 'react-native-fs';
import { OPSQLiteVectorStore } from '@react-native-rag/op-sqlite';
import { RecursiveCharacterTextSplitter } from 'react-native-rag';
import { LlamaEmbeddings } from './embeddings';
import { countVectors, databaseName, hasTable, withDatabase } from './database';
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

type StoredPassage = Passage & { position: number };

function documentName(source: string): string {
  const separator = source.lastIndexOf(' · ');
  return separator < 0 ? source : source.slice(0, separator);
}

async function storedPassages(): Promise<StoredPassage[]> {
  return withDatabase(databaseName, async db => {
    if (!(await hasTable(db, 'vectors'))) return [];
    const result = await db.execute(
      "SELECT id, document, json_extract(metadata, '$.source') AS source FROM vectors ORDER BY rowid",
    );
    return result.rows
      .map(row => {
        const source = String(row.source ?? 'Untitled');
        return {
          id: String(row.id),
          source,
          text: String(row.document),
          position: Number(source.match(/ · (\d+)$/)?.[1] ?? 0),
        };
      })
      .sort((a, b) => a.position - b.position);
  });
}

export async function documentTexts(): Promise<
  { name: string; count: number; text: string }[]
> {
  const documents = new Map<string, string[]>();
  for (const { source, text } of await storedPassages()) {
    const name = documentName(source);
    const texts = documents.get(name) ?? [];
    texts.push(text);
    documents.set(name, texts);
  }
  return [...documents].map(([name, texts]) => ({
    name,
    count: texts.length,
    text: texts.join(' '),
  }));
}

export async function listDocumentSources(): Promise<
  { name: string; count: number }[]
> {
  return (await documentTexts()).map(({ name, count }) => ({ name, count }));
}

export async function getDocumentPassages(name: string): Promise<Passage[]> {
  return (await storedPassages())
    .filter(({ source }) => documentName(source) === name)
    .map(({ id, source, text }) => ({ id, source, text }));
}

export async function deleteDocument(name: string): Promise<void> {
  const passages = await getDocumentPassages(name);
  await withDatabase(databaseName, db =>
    db.transaction(async tx => {
      for (const { id } of passages)
        await tx.execute('DELETE FROM vectors WHERE id = ?', [id]);
    }),
  );
}

export { cancelled };
