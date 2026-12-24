import { open } from '@op-engineering/op-sqlite';

export const databaseName = 'offline-ai-rag';

export async function countVectors(): Promise<number> {
  const db = open({ name: databaseName });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vectors'",
    );
    if (!tables.rows.length) return 0;
    const result = await db.execute('SELECT COUNT(*) AS count FROM vectors');
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    db.close();
  }
}

export async function clearVectorData(): Promise<void> {
  const db = open({ name: databaseName });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vectors'",
    );
    if (tables.rows.length) await db.execute('DELETE FROM vectors');
  } finally {
    db.close();
  }
}

export async function deleteDocumentVectors(
  documentId: string,
): Promise<number> {
  const db = open({ name: databaseName });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vectors'",
    );
    if (!tables.rows.length) return 0;
    const matches = "json_extract(metadata, '$.documentId') = ?";
    const found = await db.execute(
      `SELECT COUNT(*) AS count FROM vectors WHERE ${matches}`,
      [documentId],
    );
    await db.execute(`DELETE FROM vectors WHERE ${matches}`, [documentId]);
    return Number(found.rows[0]?.count ?? 0);
  } finally {
    db.close();
  }
}
