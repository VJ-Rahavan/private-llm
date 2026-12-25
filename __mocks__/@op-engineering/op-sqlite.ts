const { DatabaseSync } = require('node:sqlite');

const databases = new Map<string, any>();

export function rawDatabase(name: string) {
  if (!databases.has(name)) databases.set(name, new DatabaseSync(':memory:'));
  return databases.get(name);
}

export function resetDatabases() {
  databases.forEach(database => database.close());
  databases.clear();
}

export function open({ name }: { name: string }) {
  const database = rawDatabase(name);
  const execute = async (sql: string, params: unknown[] = []) => {
    const statement = database.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(sql))
      return { rows: statement.all(...params) };
    const { changes, lastInsertRowid } = statement.run(...params);
    return {
      rows: [],
      rowsAffected: Number(changes),
      insertId: Number(lastInsertRowid),
    };
  };
  return {
    execute,
    close: () => {},
    transaction: async (task: (tx: object) => Promise<void>) => {
      database.exec('BEGIN');
      try {
        await task({ execute });
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
