import { chunkText, cosine, retrieve, contextFor, Passage } from '../src/rag';

test('chunks text with overlap and handles empty input', () => {
  expect(chunkText('abcdefghij', 5, 2)).toEqual(['abcde', 'defgh', 'ghij']);
  expect(chunkText('   ')).toEqual([]);
  expect(() => chunkText('abc', 3, 3)).toThrow();
});

test('ranks matching vectors and ignores invalid vectors', () => {
  const passages: Passage[] = [
    { id: 'a', source: 'a.txt', text: 'A', vector: [0, 1] },
    { id: 'b', source: 'b.txt', text: 'B', vector: [1, 0] },
    { id: 'c', source: 'c.txt', text: 'C', vector: [1] },
  ];
  expect(cosine([0, 0], [1, 0])).toBe(-1);
  expect(retrieve([1, 0], passages, 1).map(p => p.id)).toEqual(['b']);
  expect(contextFor([passages[1]])).toBe('[1] b.txt\nB');
});
