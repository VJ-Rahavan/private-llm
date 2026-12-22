import { queryTerms, rankCandidates } from '../src/hybrid';
import { cosineSimilarity, reciprocalRankFusion } from '../src/ranking';
import type { QueryResult } from 'react-native-rag';

const candidate = (
  id: string,
  embedding: number[],
  document: string,
): QueryResult => ({
  id,
  embedding,
  document,
  similarity: 1,
  metadata: { documentId: id },
});

test('fuses vector and keyword rankings', () => {
  const a = candidate('a', [1, 0], 'local notes');
  const b = candidate('b', [0, 1], 'other notes');
  const c = candidate('c', [0, 1], 'local archive');
  expect(
    rankCandidates([b, a], [a, c], queryTerms('local')).map(r => r.id)[0],
  ).toBe('a');
  expect(
    reciprocalRankFusion([{ ids: ['a'] }, { ids: ['a'] }]).get('a'),
  ).toBeCloseTo(2 / 61);
});

test('handles invalid vectors and extracts searchable terms', () => {
  expect(cosineSimilarity([0], [1])).toBe(0);
  expect(cosineSimilarity([1], [1, 2])).toBe(0);
  expect([...queryTerms('Local, RAG! Local')]).toEqual(['local', 'rag']);
});
