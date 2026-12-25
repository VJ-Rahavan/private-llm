import {
  addDays,
  describeDay,
  findDay,
  findRecurrence,
  toDay,
  type Recurrence,
} from './dates';
import type { Note } from './notes';
import type { Priority, Task } from './tasks';

const DAY = 24 * 60 * 60 * 1000;
const STALE_AFTER = 7 * DAY;
const AGENDA_ITEMS = 5;
const SUGGESTIONS = 3;
const trailingSchedule =
  /(?:\s+(?:(?:on|by|due|for)\s+)?(?:today|tonight|tomorrow|daily|weekly|monthly|\d{4}-\d{2}-\d{2}|(?:every|each) (?:day|week|month)|(?:on|by|next|this|every) (?:mon|tues|wednes|thurs|fri|satur|sun)day))+$/i;
const priorityOrder: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

export type DayPlan = {
  today: string;
  overdue: Task[];
  dueToday: Task[];
  week: { day: string; tasks: Task[] }[];
  later: Task[];
  undated: Task[];
  stalled: Task[];
  notesToReview: Note[];
};

export type TaskDraft = {
  title: string;
  dueDate?: string;
  recurrence: Recurrence;
};

export function planDay(tasks: Task[], notes: Note[], now: Date): DayPlan {
  const today = toDay(now);
  const weekEnd = addDays(today, 6);
  const open = tasks
    .filter(task => task.status !== 'done')
    .sort(
      (a, b) =>
        (a.dueDate ?? '').localeCompare(b.dueDate ?? '') ||
        priorityOrder[a.priority] - priorityOrder[b.priority],
    );
  const dated = open.filter(task => task.dueDate !== null);
  const undated = open.filter(task => task.dueDate === null);
  const week = new Map<string, Task[]>();
  for (const task of dated)
    if (task.dueDate! > today && task.dueDate! <= weekEnd)
      week.set(task.dueDate!, [...(week.get(task.dueDate!) ?? []), task]);
  return {
    today,
    overdue: dated.filter(task => task.dueDate! < today),
    dueToday: dated.filter(task => task.dueDate === today),
    week: [...week].map(([day, due]) => ({ day, tasks: due })),
    later: dated.filter(task => task.dueDate! > weekEnd),
    undated,
    stalled: undated.filter(
      task => now.getTime() - task.updatedAt > STALE_AFTER,
    ),
    notesToReview: notes.filter(
      note =>
        note.reviewedAt === null &&
        (now.getTime() - note.createdAt > STALE_AFTER ||
          extractTasks(note.content, today).length > 0),
    ),
  };
}

export function needsAttention(plan: DayPlan): number {
  return (
    plan.overdue.length +
    plan.dueToday.length +
    plan.stalled.length +
    plan.notesToReview.length
  );
}

function agendaLine(label: string, tasks: Task[], describe = false): string {
  if (!tasks.length) return '';
  const shown = tasks
    .slice(0, AGENDA_ITEMS)
    .map(
      task =>
        `#${task.id} ${task.title.slice(0, 60)}` +
        (describe ? ` (${task.dueDate})` : ''),
    );
  const hidden = tasks.length - shown.length;
  return `${label}: ${shown.join('; ')}${
    hidden ? `; and ${hidden} more` : ''
  }. `;
}

export function agendaFor(plan: DayPlan, now: Date): string {
  const date = now.toLocaleDateString('en-US', { weekday: 'long' });
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes(),
  ).padStart(2, '0')}`;
  const agenda =
    agendaLine('Overdue tasks', plan.overdue, true) +
    agendaLine('Due today', plan.dueToday) +
    agendaLine(
      'Due in the next week',
      plan.week.flatMap(({ tasks }) => tasks),
      true,
    );
  return (
    `It is ${date}, ${plan.today}, ${time}. ${agenda}` +
    (plan.overdue.length || plan.dueToday.length
      ? 'When it is relevant, briefly remind the user about overdue or due tasks. '
      : '')
  );
}

export function suggestActions(plan: DayPlan, frequent: string[]): string[] {
  const suggestions = [
    ...(plan.overdue.length ? ['Help me reschedule my overdue tasks.'] : []),
    ...(plan.stalled.length
      ? [`Break "${plan.stalled[0].title}" into smaller steps.`]
      : []),
    ...frequent,
    ...(plan.notesToReview.length > 2 ? ['Summarize my recent notes.'] : []),
  ];
  return [...new Set(suggestions)].slice(0, SUGGESTIONS);
}

export function draftTask(text: string, today: string): TaskDraft {
  const phrase = text.replace(/\s+/g, ' ').trim();
  const dueDate = findDay(phrase, today);
  const recurrence = findRecurrence(phrase);
  const title =
    dueDate || recurrence !== 'none'
      ? phrase.replace(trailingSchedule, '')
      : phrase;
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    dueDate,
    recurrence,
  };
}

export function extractTasks(note: string, today: string): TaskDraft[] {
  const patterns = [
    /^\s*(?:[-*]\s*)?\[ \]\s*(.+)$/,
    /^\s*(?:[-*]\s*)?(?:todo|to-do|action)\b\s*[:-]?\s*(.+)$/i,
    /\b(?:remind me to|remember to|don['’]t forget to|(?:i|we) (?:need|have) to|(?:i|we) must)\s+([^.!?;]+)/i,
  ];
  const drafts = note
    .split(/\n|(?<=[.!?;])\s+/)
    .map(line => patterns.map(p => line.match(p)?.[1]).find(Boolean))
    .filter((text): text is string => !!text?.trim())
    .map(text => draftTask(text.replace(/[.!;]+$/, ''), today));
  return [...new Map(drafts.map(d => [d.title.toLowerCase(), d])).values()];
}

export function describeDue(task: Task, today: string): string {
  return [
    task.dueDate ? describeDay(task.dueDate, today) : 'No date',
    task.priority === 'medium' ? '' : `${task.priority} priority`,
    task.recurrence === 'none' ? '' : `repeats ${task.recurrence}`,
    task.streak > 1 ? `streak ${task.streak}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
