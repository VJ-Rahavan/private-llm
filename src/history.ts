import { open, type DB } from '@op-engineering/op-sqlite';

export const historyDatabase = 'offline-ai-history';
const TITLE_LENGTH = 48;

export type Conversation = {
  id: number;
  title: string;
  updatedAt: number;
};

export type StoredMessage = {
  role: 'user' | 'assistant';
  text: string;
  sources?: { source: string; text: string }[];
  toolUses?: { name: string; args: Record<string, unknown>; result: string }[];
};

async function withHistory<T>(task: (db: DB) => Promise<T>): Promise<T> {
  const db = open({ name: historyDatabase });
  try {
    return await task(db);
  } finally {
    db.close();
  }
}

export function titleFrom(text: string): string {
  const title = text.replace(/\s+/g, ' ').trim();
  if (!title) return 'Untitled chat';
  const characters = Array.from(title);
  return characters.length > TITLE_LENGTH
    ? characters.slice(0, TITLE_LENGTH).join('').trimEnd() + '…'
    : title;
}

export async function initHistory(): Promise<void> {
  await withHistory(db =>
    db.transaction(async tx => {
      await tx.execute(`CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`);
      await tx.execute(`CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        sources TEXT,
        tool_uses TEXT,
        created_at INTEGER NOT NULL,
        conversation_id INTEGER
      )`);
      const columns = await tx.execute('PRAGMA table_info(chat_messages)');
      if (!columns.rows.some(column => column.name === 'conversation_id'))
        await tx.execute(
          'ALTER TABLE chat_messages ADD COLUMN conversation_id INTEGER',
        );
      await tx.execute(
        'CREATE INDEX IF NOT EXISTS chat_messages_conversation ON chat_messages(conversation_id)',
      );
      const unassigned = await tx.execute(
        `SELECT content, (SELECT MAX(created_at) FROM chat_messages WHERE conversation_id IS NULL) AS updated_at
         FROM chat_messages WHERE conversation_id IS NULL
         ORDER BY role = 'user' DESC, id ASC LIMIT 1`,
      );
      const first = unassigned.rows[0];
      if (!first) return;
      const conversation = await tx.execute(
        'INSERT INTO conversations (title, updated_at) VALUES (?, ?)',
        [titleFrom(String(first.content)), first.updated_at],
      );
      await tx.execute(
        'UPDATE chat_messages SET conversation_id = ? WHERE conversation_id IS NULL',
        [conversation.insertId!],
      );
    }),
  );
}

export async function listConversations(): Promise<Conversation[]> {
  return withHistory(async db => {
    const result = await db.execute(
      'SELECT id, title, updated_at FROM conversations ORDER BY updated_at DESC, id DESC',
    );
    return result.rows.map(row => ({
      id: Number(row.id),
      title: String(row.title),
      updatedAt: Number(row.updated_at),
    }));
  });
}

export async function createConversation(title: string): Promise<number> {
  return withHistory(async db => {
    const result = await db.execute(
      'INSERT INTO conversations (title, updated_at) VALUES (?, ?)',
      [titleFrom(title), Date.now()],
    );
    return result.insertId!;
  });
}

export async function renameConversation(
  id: number,
  title: string,
): Promise<void> {
  await withHistory(db =>
    db.execute('UPDATE conversations SET title = ? WHERE id = ?', [
      titleFrom(title),
      id,
    ]),
  );
}

export async function deleteConversation(id: number): Promise<void> {
  await withHistory(db =>
    db.transaction(async tx => {
      await tx.execute('DELETE FROM chat_messages WHERE conversation_id = ?', [
        id,
      ]);
      await tx.execute('DELETE FROM conversations WHERE id = ?', [id]);
    }),
  );
}

export async function saveMessage(
  conversationId: number,
  message: StoredMessage,
): Promise<void> {
  const now = Date.now();
  await withHistory(db =>
    db.transaction(async tx => {
      await tx.execute(
        'INSERT INTO chat_messages (conversation_id, role, content, sources, tool_uses, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          conversationId,
          message.role,
          message.text,
          message.sources ? JSON.stringify(message.sources) : null,
          message.toolUses ? JSON.stringify(message.toolUses) : null,
          now,
        ],
      );
      await tx.execute('UPDATE conversations SET updated_at = ? WHERE id = ?', [
        now,
        conversationId,
      ]);
    }),
  );
}

export async function loadMessages(
  conversationId: number,
): Promise<StoredMessage[]> {
  return withHistory(async db => {
    const result = await db.execute(
      'SELECT role, content, sources, tool_uses FROM chat_messages WHERE conversation_id = ? ORDER BY id ASC',
      [conversationId],
    );
    return result.rows.map(row => ({
      role: row.role as 'user' | 'assistant',
      text: String(row.content),
      sources: row.sources ? JSON.parse(String(row.sources)) : undefined,
      toolUses: row.tool_uses ? JSON.parse(String(row.tool_uses)) : undefined,
    }));
  });
}

export async function frequentPrompts(): Promise<string[]> {
  return withHistory(async db => {
    const result = await db.execute(
      `SELECT content FROM chat_messages
       WHERE role = 'user' AND LENGTH(content) BETWEEN 8 AND 100
       GROUP BY LOWER(TRIM(content)) HAVING COUNT(*) > 1
       ORDER BY COUNT(*) DESC, MAX(id) DESC LIMIT 2`,
    );
    return result.rows.map(row => String(row.content));
  });
}
