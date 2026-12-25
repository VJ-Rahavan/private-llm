import { addMissingColumns, hasTable, withDatabase } from './database';
import { nextOccurrence, toDay, type Recurrence } from './dates';

export const tasksDatabase = 'offline-ai-tasks';

export type Priority = 'high' | 'medium' | 'low';
export type TaskStatus = 'pending' | 'in_progress' | 'done';

export type Task = {
  id: number;
  title: string;
  details: string;
  priority: Priority;
  status: TaskStatus;
  dueDate: string | null;
  recurrence: Recurrence;
  streak: number;
  lastCompleted: string | null;
  createdAt: number;
  updatedAt: number;
};

type TaskFields = Pick<
  Task,
  'title' | 'details' | 'priority' | 'status' | 'dueDate' | 'recurrence'
>;

function toTask(row: Record<string, unknown>): Task {
  return {
    id: Number(row.id),
    title: String(row.title),
    details: String(row.details),
    priority: row.priority as Priority,
    status: row.status as TaskStatus,
    dueDate: row.due_date as string | null,
    recurrence: row.recurrence as Recurrence,
    streak: Number(row.streak),
    lastCompleted: row.last_completed as string | null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function initTasks(): Promise<void> {
  await withDatabase(tasksDatabase, async db => {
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
    await addMissingColumns(db, 'tasks', {
      recurrence: "TEXT NOT NULL DEFAULT 'none'",
      streak: 'INTEGER NOT NULL DEFAULT 0',
      last_completed: 'TEXT',
    });
  });
}

export async function createTask(fields: {
  title: string;
  details?: string;
  priority?: Priority;
  dueDate?: string;
  recurrence?: Recurrence;
}): Promise<Task> {
  const now = Date.now();
  const recurrence = fields.recurrence ?? 'none';
  const task = {
    title: fields.title,
    details: fields.details ?? '',
    priority: fields.priority ?? ('medium' as const),
    dueDate:
      fields.dueDate ?? (recurrence === 'none' ? null : toDay(new Date(now))),
    recurrence,
  };
  return withDatabase(tasksDatabase, async db => {
    const result = await db.execute(
      'INSERT INTO tasks (title, details, priority, due_date, recurrence, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        task.title,
        task.details,
        task.priority,
        task.dueDate,
        task.recurrence,
        now,
        now,
      ],
    );
    return {
      ...task,
      id: result.insertId!,
      status: 'pending' as const,
      streak: 0,
      lastCompleted: null,
      createdAt: now,
      updatedAt: now,
    };
  });
}

export async function listTasks(statusFilter?: TaskStatus): Promise<Task[]> {
  return withDatabase(tasksDatabase, async db => {
    const result = await db.execute(
      `SELECT * FROM tasks ${
        statusFilter ? 'WHERE status = ?' : ''
      } ORDER BY created_at DESC, id DESC`,
      statusFilter ? [statusFilter] : [],
    );
    return result.rows.map(toTask);
  });
}

export function completeRecurring(task: Task, today: string): Task {
  if (task.recurrence === 'none') return { ...task, status: 'done' };
  const due = task.dueDate ?? today;
  if (task.lastCompleted === today && due > today) return task;
  return {
    ...task,
    status: 'pending',
    dueDate: nextOccurrence(due, task.recurrence, today),
    streak: today <= due ? task.streak + 1 : 1,
    lastCompleted: today,
  };
}

export async function updateTask(
  id: number,
  fields: Partial<TaskFields>,
): Promise<Task | null> {
  return withDatabase(tasksDatabase, async db => {
    const found = await db.execute('SELECT * FROM tasks WHERE id = ?', [id]);
    if (!found.rows.length) return null;
    const today = toDay(new Date());
    let task: Task = { ...toTask(found.rows[0]), ...fields };
    if (task.recurrence !== 'none') task.dueDate = task.dueDate ?? today;
    if (fields.status === 'done') task = completeRecurring(task, today);
    task.updatedAt = Date.now();
    await db.execute(
      `UPDATE tasks SET title = ?, details = ?, priority = ?, status = ?, due_date = ?,
       recurrence = ?, streak = ?, last_completed = ?, updated_at = ? WHERE id = ?`,
      [
        task.title,
        task.details,
        task.priority,
        task.status,
        task.dueDate,
        task.recurrence,
        task.streak,
        task.lastCompleted,
        task.updatedAt,
        id,
      ],
    );
    return task;
  });
}

export async function deleteTask(id: number): Promise<void> {
  await withDatabase(tasksDatabase, db =>
    db.execute('DELETE FROM tasks WHERE id = ?', [id]),
  );
}

export async function taskCount(): Promise<number> {
  return withDatabase(tasksDatabase, async db => {
    if (!(await hasTable(db, 'tasks'))) return 0;
    const result = await db.execute(
      "SELECT COUNT(*) AS count FROM tasks WHERE status != 'done'",
    );
    return Number(result.rows[0]?.count ?? 0);
  });
}
