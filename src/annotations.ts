import { hasTable, withDatabase } from './database';

const annotationsDatabase = 'offline-ai-annotations';

export type Annotation = { highlighted: boolean; comment: string };

export async function initAnnotations(): Promise<void> {
  await withDatabase(annotationsDatabase, db =>
    db.execute(`CREATE TABLE IF NOT EXISTS annotations (
      document TEXT NOT NULL,
      source TEXT NOT NULL,
      highlighted INTEGER NOT NULL,
      comment TEXT NOT NULL,
      PRIMARY KEY (document, source)
    )`),
  );
}

export async function listAnnotations(
  document: string,
): Promise<Map<string, Annotation>> {
  return withDatabase(annotationsDatabase, async db => {
    if (!(await hasTable(db, 'annotations'))) return new Map();
    const result = await db.execute(
      'SELECT source, highlighted, comment FROM annotations WHERE document = ?',
      [document],
    );
    return new Map(
      result.rows.map(row => [
        String(row.source),
        { highlighted: !!row.highlighted, comment: String(row.comment) },
      ]),
    );
  });
}

export async function saveAnnotation(
  document: string,
  source: string,
  { highlighted, comment }: Annotation,
): Promise<void> {
  await withDatabase(annotationsDatabase, db =>
    highlighted || comment
      ? db.execute(
          'INSERT OR REPLACE INTO annotations (document, source, highlighted, comment) VALUES (?, ?, ?, ?)',
          [document, source, highlighted ? 1 : 0, comment],
        )
      : db.execute(
          'DELETE FROM annotations WHERE document = ? AND source = ?',
          [document, source],
        ),
  );
}

export async function deleteAnnotations(document: string): Promise<void> {
  await withDatabase(annotationsDatabase, db =>
    db.execute('DELETE FROM annotations WHERE document = ?', [document]),
  );
}
