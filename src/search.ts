import { databaseName, hasTable, withDatabase } from './database';
import { historyDatabase } from './history';
import { queryTerms } from './hybrid';
import { notesDatabase } from './notes';
import { termCoverage } from './ranking';
import { tasksDatabase } from './tasks';

const CANDIDATES = 200;
const RESULTS = 40;
const SNIPPET_LENGTH = 160;

export type SearchKind = 'note' | 'task' | 'document' | 'chat';

export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  snippet: string;
};

type Source = {
  kind: SearchKind;
  database: string;
  table: string;
  select: string;
  text: string;
  filter?: string;
};

const sources: Source[] = [
  {
    kind: 'task',
    database: tasksDatabase,
    table: 'tasks',
    select: "id, title, title || ' ' || details AS text",
    text: "title || ' ' || details",
  },
  {
    kind: 'note',
    database: notesDatabase,
    table: 'notes',
    select:
      "id, 'Note' AS title, TRIM(content || ' ' || REPLACE(REPLACE(REPLACE(REPLACE(tags, '[', ''), ']', ''), '\"', ''), ',', ', ')) AS text",
    text: "content || ' ' || tags",
  },
  {
    kind: 'document',
    database: databaseName,
    table: 'vectors',
    select: "id, json_extract(metadata, '$.source') AS title, document AS text",
    text: 'document',
  },
  {
    kind: 'chat',
    database: historyDatabase,
    table: 'chat_messages',
    select:
      'conversation_id AS id, (SELECT title FROM conversations WHERE id = conversation_id) AS title, content AS text',
    text: 'content',
  },
];

export function snippetFor(text: string, terms: Set<string>): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  const first = Math.min(
    ...[...terms].map(term => lower.indexOf(term)).filter(at => at >= 0),
  );
  const start = Number.isFinite(first) ? Math.max(0, first - 40) : 0;
  const end = start + SNIPPET_LENGTH;
  return (
    (start ? '…' : '') +
    flat.slice(start, end).trim() +
    (end < flat.length ? '…' : '')
  );
}

export async function searchEverything(
  query: string,
  { answersOnly = false }: { answersOnly?: boolean } = {},
): Promise<SearchHit[]> {
  const terms = queryTerms(query);
  if (!terms.size) return [];
  const patterns = [...terms].map(term => `%${term}%`);
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const source of sources) {
    const matches = patterns.map(() => `${source.text} LIKE ?`).join(' OR ');
    const onlyAnswers =
      source.kind === 'chat' && answersOnly ? "role = 'assistant' AND" : '';
    const rows = await withDatabase(source.database, async db =>
      (await hasTable(db, source.table))
        ? (
            await db.execute(
              `SELECT ${source.select} FROM ${source.table}
               WHERE ${onlyAnswers} (${matches}) ORDER BY rowid DESC LIMIT ${CANDIDATES}`,
              patterns,
            )
          ).rows
        : [],
    );
    for (const row of rows) {
      const text = String(row.text);
      const score = termCoverage(text, terms);
      if (score < 0.5) continue;
      scored.push({
        score,
        hit: {
          kind: source.kind,
          id: String(row.id),
          title: String(row.title ?? 'Untitled'),
          snippet: snippetFor(text, terms),
        },
      });
    }
  }
  const seen = new Set<string>();
  return scored
    .sort((a, b) => b.score - a.score)
    .map(({ hit }) => hit)
    .filter(hit => {
      const key = `${hit.kind}:${hit.id}`;
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, RESULTS);
}
