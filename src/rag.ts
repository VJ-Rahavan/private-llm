export type Passage = {
  id: string;
  source: string;
  text: string;
};

export function contextFor(passages: Passage[]): string {
  return passages
    .map((p, i) => `[${i + 1}] ${p.source}\n${p.text}`)
    .join('\n\n');
}
