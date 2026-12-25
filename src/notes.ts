import { addMissingColumns, hasTable, withDatabase } from './database';

export const notesDatabase = 'offline-ai-notes';

export type Note = {
  id: number;
  content: string;
  tags: string[];
  createdAt: number;
  reviewedAt: number | null;
};

function toNote(row: Record<string, unknown>): Note {
  return {
    id: Number(row.id),
    content: String(row.content),
    tags: JSON.parse(String(row.tags)),
    createdAt: Number(row.created_at),
    reviewedAt: row.reviewed_at === null ? null : Number(row.reviewed_at),
  };
}

export async function initNotes(): Promise<void> {
  await withDatabase(notesDatabase, async db => {
    await db.execute(`CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    )`);
    await addMissingColumns(db, 'notes', { reviewed_at: 'INTEGER' });
  });
}

export async function saveNote(fields: {
  content: string;
  tags?: string[];
}): Promise<Note> {
  const note = {
    content: fields.content,
    tags: fields.tags ?? [],
    createdAt: Date.now(),
    reviewedAt: null,
  };
  return withDatabase(notesDatabase, async db => {
    const result = await db.execute(
      'INSERT INTO notes (content, tags, created_at) VALUES (?, ?, ?)',
      [note.content, JSON.stringify(note.tags), note.createdAt],
    );
    return { ...note, id: result.insertId! };
  });
}

export async function listNotes(limit = 20): Promise<Note[]> {
  return withDatabase(notesDatabase, async db => {
    if (!(await hasTable(db, 'notes'))) return [];
    const result = await db.execute(
      'SELECT * FROM notes ORDER BY created_at DESC, id DESC LIMIT ?',
      [limit],
    );
    return result.rows.map(toNote);
  });
}

export async function searchNotes(query: string): Promise<Note[]> {
  return withDatabase(notesDatabase, async db => {
    if (!(await hasTable(db, 'notes'))) return [];
    const result = await db.execute(
      'SELECT * FROM notes WHERE content LIKE ? ORDER BY created_at DESC LIMIT 10',
      [`%${query}%`],
    );
    return result.rows.map(toNote);
  });
}

export async function markNoteReviewed(id: number): Promise<void> {
  await withDatabase(notesDatabase, db =>
    db.execute('UPDATE notes SET reviewed_at = ? WHERE id = ?', [
      Date.now(),
      id,
    ]),
  );
}

export async function deleteNote(id: number): Promise<void> {
  await withDatabase(notesDatabase, db =>
    db.execute('DELETE FROM notes WHERE id = ?', [id]),
  );
}

export async function noteCount(): Promise<number> {
  return withDatabase(notesDatabase, async db => {
    if (!(await hasTable(db, 'notes'))) return 0;
    const result = await db.execute('SELECT COUNT(*) AS count FROM notes');
    return Number(result.rows[0]?.count ?? 0);
  });
}
