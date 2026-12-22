import { open } from '@op-engineering/op-sqlite';

const DB_NAME = 'offline-ai-notes';

export type Note = {
  id: number;
  content: string;
  tags: string[];
  createdAt: number;
};

export async function initNotes(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    )`);
  } finally {
    db.close();
  }
}

export async function saveNote(fields: {
  content: string;
  tags?: string[];
}): Promise<Note> {
  const now = Date.now();
  const db = open({ name: DB_NAME });
  try {
    const result = await db.execute(
      'INSERT INTO notes (content, tags, created_at) VALUES (?, ?, ?)',
      [fields.content, JSON.stringify(fields.tags ?? []), now],
    );
    return {
      id: result.insertId!,
      content: fields.content,
      tags: fields.tags ?? [],
      createdAt: now,
    };
  } finally {
    db.close();
  }
}

export async function listNotes(limit = 20): Promise<Note[]> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notes'",
    );
    if (!tables.rows.length) return [];
    const result = await db.execute(
      'SELECT * FROM notes ORDER BY created_at DESC LIMIT ?',
      [limit],
    );
    return result.rows.map((row: any) => ({
      id: row.id as number,
      content: row.content as string,
      tags: JSON.parse(row.tags as string),
      createdAt: row.created_at as number,
    }));
  } finally {
    db.close();
  }
}

export async function searchNotes(query: string): Promise<Note[]> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notes'",
    );
    if (!tables.rows.length) return [];
    const result = await db.execute(
      'SELECT * FROM notes WHERE content LIKE ? ORDER BY created_at DESC LIMIT 10',
      [`%${query}%`],
    );
    return result.rows.map((row: any) => ({
      id: row.id as number,
      content: row.content as string,
      tags: JSON.parse(row.tags as string),
      createdAt: row.created_at as number,
    }));
  } finally {
    db.close();
  }
}

export async function noteCount(): Promise<number> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notes'",
    );
    if (!tables.rows.length) return 0;
    const result = await db.execute('SELECT COUNT(*) AS count FROM notes');
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    db.close();
  }
}
