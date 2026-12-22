import { open } from '@op-engineering/op-sqlite';

const DB_NAME = 'offline-ai-tasks';

export type Priority = 'high' | 'medium' | 'low';
export type TaskStatus = 'pending' | 'in_progress' | 'done';

export type Task = {
  id: number;
  title: string;
  details: string;
  priority: Priority;
  status: TaskStatus;
  dueDate: string | null;
  createdAt: number;
  updatedAt: number;
};

export async function initTasks(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'pending',
      due_date TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`);
  } finally {
    db.close();
  }
}

export async function createTask(fields: {
  title: string;
  details?: string;
  priority?: Priority;
  dueDate?: string;
}): Promise<Task> {
  const now = Date.now();
  const db = open({ name: DB_NAME });
  try {
    const result = await db.execute(
      'INSERT INTO tasks (title, details, priority, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [
        fields.title,
        fields.details ?? '',
        fields.priority ?? 'medium',
        fields.dueDate ?? null,
        now,
        now,
      ],
    );
    return {
      id: result.insertId!,
      title: fields.title,
      details: fields.details ?? '',
      priority: fields.priority ?? 'medium',
      status: 'pending',
      dueDate: fields.dueDate ?? null,
      createdAt: now,
      updatedAt: now,
    };
  } finally {
    db.close();
  }
}

export async function listTasks(
  statusFilter?: TaskStatus,
): Promise<Task[]> {
  const db = open({ name: DB_NAME });
  try {
    const query = statusFilter
      ? 'SELECT * FROM tasks WHERE status = ? ORDER BY created_at DESC'
      : 'SELECT * FROM tasks ORDER BY created_at DESC';
    const params = statusFilter ? [statusFilter] : [];
    const result = await db.execute(query, params);
    return result.rows.map((row: any) => ({
      id: row.id as number,
      title: row.title as string,
      details: row.details as string,
      priority: row.priority as Priority,
      status: row.status as TaskStatus,
      dueDate: row.due_date as string | null,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    }));
  } finally {
    db.close();
  }
}

export async function updateTask(
  id: number,
  fields: Partial<{ title: string; details: string; priority: Priority; status: TaskStatus; dueDate: string | null }>,
): Promise<boolean> {
  const sets: string[] = [];
  const values: (string | number | null)[] = [];
  if (fields.title !== undefined) { sets.push('title = ?'); values.push(fields.title); }
  if (fields.details !== undefined) { sets.push('details = ?'); values.push(fields.details); }
  if (fields.priority !== undefined) { sets.push('priority = ?'); values.push(fields.priority); }
  if (fields.status !== undefined) { sets.push('status = ?'); values.push(fields.status); }
  if (fields.dueDate !== undefined) { sets.push('due_date = ?'); values.push(fields.dueDate); }
  if (!sets.length) return false;
  sets.push('updated_at = ?');
  values.push(Date.now());
  values.push(id);
  const db = open({ name: DB_NAME });
  try {
    const result = await db.execute(
      `UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`,
      values,
    );
    return (result.rowsAffected ?? 0) > 0;
  } finally {
    db.close();
  }
}

export async function taskCount(): Promise<number> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'",
    );
    if (!tables.rows.length) return 0;
    const result = await db.execute(
      "SELECT COUNT(*) AS count FROM tasks WHERE status != 'done'",
    );
    return Number(result.rows[0]?.count ?? 0);
  } finally {
    db.close();
  }
}
