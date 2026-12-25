export type Recurrence = 'none' | 'daily' | 'weekly' | 'monthly';

const weekdays = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export function toDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}-${String(date.getDate()).padStart(2, '0')}`;
}

function fromDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export function isDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && toDay(fromDay(text)) === text;
}

export function addDays(day: string, count: number): string {
  const date = fromDay(day);
  date.setDate(date.getDate() + count);
  return toDay(date);
}

function addMonths(day: string, count: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const lastDate = new Date(year, month + count, 0).getDate();
  return toDay(new Date(year, month - 1 + count, Math.min(date, lastDate)));
}

export function nextOccurrence(
  due: string,
  recurrence: Exclude<Recurrence, 'none'>,
  today: string,
): string {
  let next = due;
  for (let step = 1; next <= due || next <= today; step++)
    next =
      recurrence === 'monthly'
        ? addMonths(due, step)
        : addDays(due, step * (recurrence === 'weekly' ? 7 : 1));
  return next;
}

export function describeDay(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  return fromDay(day).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function findDay(text: string, today: string): string | undefined {
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (iso && isDay(iso)) return iso;
  if (/\btomorrow\b/i.test(text)) return addDays(today, 1);
  if (/\b(today|tonight)\b/i.test(text)) return today;
  const named = text
    .match(
      /\b(?:on|by|next|this|every) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i,
    )?.[1]
    .toLowerCase();
  if (!named) return undefined;
  const distance =
    (weekdays.indexOf(named) - fromDay(today).getDay() + 7) % 7 || 7;
  return addDays(today, distance);
}

export function findRecurrence(text: string): Recurrence {
  if (/\b(every ?day|daily|each day)\b/i.test(text)) return 'daily';
  if (/\b(every month|monthly|each month)\b/i.test(text)) return 'monthly';
  if (
    /\b(every week|weekly|each week|every (sun|mon|tues|wednes|thurs|fri|satur)day)\b/i.test(
      text,
    )
  )
    return 'weekly';
  return 'none';
}
