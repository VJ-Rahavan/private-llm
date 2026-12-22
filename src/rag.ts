export type Passage = {
  id: string;
  source: string;
  text: string;
  vector: number[];
};

export function chunkText(text: string, size = 900, overlap = 150): string[] {
  if (size <= 0 || overlap < 0 || overlap >= size) {
    throw new Error('Invalid chunk size or overlap');
  }
  const clean = text.replace(/\r\n/g, '\n').trim();
  const chunks: string[] = [];
  for (let start = 0; start < clean.length; start += size - overlap) {
    const chunk = clean.slice(start, start + size).trim();
    if (chunk) chunks.push(chunk);
    if (start + size >= clean.length) break;
  }
  return chunks;
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return -1;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : -1;
}

export function retrieve(
  query: number[],
  passages: Passage[],
  limit = 4,
): Passage[] {
  return passages
    .map(p => ({ passage: p, score: cosine(query, p.vector) }))
    .filter(p => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(p => p.passage);
}

export function contextFor(passages: Passage[]): string {
  return passages
    .map((p, i) => `[${i + 1}] ${p.source}\n${p.text}`)
    .join('\n\n');
}
