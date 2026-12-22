import type { OPSQLiteVectorStore } from '@react-native-rag/op-sqlite';
import type { Embeddings, QueryResult } from 'react-native-rag';
import {
  cosineSimilarity,
  maximalMarginalRelevance,
  reciprocalRankFusion,
  termCoverage,
} from './ranking';
import type { Passage } from './rag';

const POOL_SIZE = 20;
const RESULT_COUNT = 4;

export async function ensureKeywordIndex(
  store: OPSQLiteVectorStore,
): Promise<boolean> {
  try {
    const db = store.db;
    await db.execute(
      'CREATE VIRTUAL TABLE IF NOT EXISTS vector_keywords USING fts5(id UNINDEXED, document)',
    );
    await db.execute(`CREATE TRIGGER IF NOT EXISTS vector_keywords_insert AFTER INSERT ON vectors BEGIN
      INSERT INTO vector_keywords(id, document) VALUES (new.id, new.document); END`);
    await db.execute(`CREATE TRIGGER IF NOT EXISTS vector_keywords_delete AFTER DELETE ON vectors BEGIN
      DELETE FROM vector_keywords WHERE id = old.id; END`);
    await db.execute(`CREATE TRIGGER IF NOT EXISTS vector_keywords_update AFTER UPDATE ON vectors BEGIN
      DELETE FROM vector_keywords WHERE id = old.id;
      INSERT INTO vector_keywords(id, document) VALUES (new.id, new.document); END`);
    await db.execute(`INSERT INTO vector_keywords(id, document)
      SELECT id, document FROM vectors WHERE id NOT IN (SELECT id FROM vector_keywords)`);
    return true;
  } catch (error) {
    console.warn('Keyword index unavailable; using vector search.', error);
    return false;
  }
}

export function queryTerms(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter(term => term.length > 1)
      .slice(0, 12),
  );
}

export function rankCandidates(
  vector: QueryResult[],
  keywords: QueryResult[],
  terms: Set<string>,
): QueryResult[] {
  const byId = new Map<string, QueryResult>();
  for (const candidate of [...vector, ...keywords])
    byId.set(candidate.id, candidate);
  const fused = reciprocalRankFusion([
    { ids: vector.map(r => r.id), weight: 1 },
    { ids: keywords.map(r => r.id), weight: 1 },
  ]);
  const max = Math.max(...fused.values(), Number.EPSILON);
  const candidates = [...byId.values()].map(r => ({
    id: r.id,
    embedding: r.embedding,
    relevance:
      ((fused.get(r.id) ?? 0) / max) *
      (1 + 0.25 * termCoverage(r.document ?? '', terms)),
  }));
  const docs = new Set(
    [...byId.values()].map(r => r.metadata?.documentId).filter(Boolean),
  );
  const selected = maximalMarginalRelevance(
    candidates,
    RESULT_COUNT,
    undefined,
    docs.size > 1
      ? {
          groupOf: c =>
            byId.get(c.id)?.metadata?.documentId as string | undefined,
          maxPerGroup: 2,
        }
      : {},
  );
  return selected.map(c => byId.get(c.id)!);
}

export async function hybridSearch(
  store: OPSQLiteVectorStore,
  embeddings: Embeddings,
  question: string,
  keywordReady: boolean,
): Promise<Passage[]> {
  const queryEmbedding = await embeddings.embed(question, { kind: 'query' });
  const vector = await store.query({ queryEmbedding, nResults: POOL_SIZE });
  const terms = queryTerms(question);
  let keywords: QueryResult[] = [];
  if (keywordReady && terms.size) {
    const match = [...terms].map(t => `"${t}"`).join(' OR ');
    const rows = await store.db.execute(
      `SELECT v.id, v.document, v.embedding, v.metadata
      FROM vector_keywords JOIN vectors v ON v.id = vector_keywords.id
      WHERE vector_keywords MATCH ? ORDER BY bm25(vector_keywords) LIMIT ?`,
      [match, POOL_SIZE],
    );
    keywords = rows.rows.map((row: any) => {
      const embedding = Array.from(
        new Float32Array(row.embedding as ArrayBuffer),
      );
      return {
        id: String(row.id),
        document: row.document,
        embedding,
        metadata: row.metadata ? JSON.parse(row.metadata as string) : undefined,
        similarity: cosineSimilarity(queryEmbedding, embedding),
      };
    });
  }
  return rankCandidates(vector, keywords, terms).map(r => ({
    id: r.id,
    text: r.document ?? '',
    source: String(r.metadata?.source ?? 'Document'),
  }));
}
