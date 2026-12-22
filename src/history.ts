import { open } from '@op-engineering/op-sqlite';

const DB_NAME = 'offline-ai-history';

export async function initHistory(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      sources TEXT,
      tool_uses TEXT,
      created_at INTEGER NOT NULL
    )`);
  } finally {
    db.close();
  }
}

export async function saveMessage(msg: {
  role: string;
  content: string;
  sources?: { source: string; text: string }[];
  toolUses?: { name: string; args?: Record<string, unknown>; result: string }[];
}): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(
      'INSERT INTO chat_messages (role, content, sources, tool_uses, created_at) VALUES (?, ?, ?, ?, ?)',
      [
        msg.role,
        msg.content,
        msg.sources ? JSON.stringify(msg.sources) : null,
        msg.toolUses ? JSON.stringify(msg.toolUses) : null,
        Date.now(),
      ],
    );
  } finally {
    db.close();
  }
}

export type StoredMessage = {
  role: 'user' | 'assistant';
  text: string;
  sources?: { source: string; text: string }[];
  toolUses?: { name: string; args: Record<string, unknown>; result: string }[];
};

export async function loadMessages(): Promise<StoredMessage[]> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'chat_messages'",
    );
    if (!tables.rows.length) return [];
    const result = await db.execute(
      'SELECT role, content, sources, tool_uses FROM chat_messages ORDER BY created_at ASC',
    );
    return result.rows.map((row: any) => ({
      role: row.role as 'user' | 'assistant',
      text: row.content as string,
      sources: row.sources ? JSON.parse(row.sources as string) : undefined,
      toolUses: row.tool_uses
        ? JSON.parse(row.tool_uses as string)
        : undefined,
    }));
  } finally {
    db.close();
  }
}

export async function clearHistory(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'chat_messages'",
    );
    if (tables.rows.length) await db.execute('DELETE FROM chat_messages');
  } finally {
    db.close();
  }
}
