import { open } from '@op-engineering/op-sqlite';
import { withDatabase } from './database';

const DB_NAME = 'offline-ai-insights';

export async function initInsights(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(`CREATE TABLE IF NOT EXISTS insight_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`);
  } finally {
    db.close();
  }
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function shouldShowBriefing(): Promise<boolean> {
  const db = open({ name: DB_NAME });
  try {
    const tables = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'insight_state'",
    );
    if (!tables.rows.length) return true;
    const result = await db.execute(
      "SELECT value FROM insight_state WHERE key = 'last_briefing'",
    );
    if (!result.rows.length) return true;
    return (result.rows[0] as any).value !== todayKey();
  } finally {
    db.close();
  }
}

export async function markBriefingShown(): Promise<void> {
  const db = open({ name: DB_NAME });
  try {
    await db.execute(
      `INSERT OR REPLACE INTO insight_state (key, value) VALUES ('last_briefing', ?)`,
      [todayKey()],
    );
  } finally {
    db.close();
  }
}

export async function setupDismissed(): Promise<boolean> {
  return withDatabase(DB_NAME, async db => {
    const result = await db.execute(
      "SELECT value FROM insight_state WHERE key = 'setup_dismissed'",
    );
    return result.rows.length > 0;
  });
}

export async function dismissSetup(): Promise<void> {
  await withDatabase(DB_NAME, db =>
    db.execute(
      "INSERT OR REPLACE INTO insight_state (key, value) VALUES ('setup_dismissed', 'yes')",
    ),
  );
}

export function buildBriefingPrompt(): string {
  return (
    'Give me a daily briefing. ' +
    "Use get_current_datetime to know today's date. " +
    'Use list_tasks to review my pending and in-progress tasks. ' +
    'Summarize what I have on my plate, highlight anything due soon, ' +
    'and suggest a focus for today. Keep it concise and actionable.'
  );
}

export function buildPlanningPrompt(): string {
  return (
    'Help me plan my day. ' +
    "Use get_current_datetime for today's date. " +
    'Use list_tasks to get all my pending and in-progress tasks. ' +
    'Create a prioritized plan for today: ' +
    '1) List the top 3 things I should focus on, based on priority and due dates. ' +
    '2) Flag any overdue or due-today tasks as urgent. ' +
    '3) Suggest which tasks to defer if I have too many. ' +
    'Be specific and actionable.'
  );
}
