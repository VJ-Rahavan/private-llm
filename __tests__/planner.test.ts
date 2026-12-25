import {
  addDays,
  findDay,
  findRecurrence,
  isDay,
  nextOccurrence,
} from '../src/dates';
import type { Note } from '../src/notes';
import {
  agendaFor,
  draftTask,
  extractTasks,
  needsAttention,
  planDay,
  suggestActions,
} from '../src/planner';
import { completeRecurring, type Task } from '../src/tasks';

const now = new Date(2026, 11, 25, 9, 5);
const today = '2026-12-25';

const task = (fields: Partial<Task>): Task => ({
  id: 1,
  title: 'Task',
  details: '',
  priority: 'medium',
  status: 'pending',
  dueDate: null,
  recurrence: 'none',
  streak: 0,
  lastCompleted: null,
  createdAt: now.getTime(),
  updatedAt: now.getTime(),
  ...fields,
});
const note = (fields: Partial<Note>): Note => ({
  id: 1,
  content: 'An idea',
  tags: [],
  createdAt: now.getTime(),
  reviewedAt: null,
  ...fields,
});

test('handles calendar edges', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(isDay('2026-02-30')).toBe(false);
  expect(isDay('2028-02-29')).toBe(true);
});

test.each([
  ['2026-12-25', 'daily', '2026-12-26'],
  ['2026-12-20', 'daily', '2026-12-26'],
  ['2026-12-11', 'weekly', '2027-01-01'],
  ['2026-12-28', 'weekly', '2027-01-04'],
  ['2026-10-31', 'monthly', '2026-12-31'],
] as const)('moves %s %s to %s', (due, recurrence, next) => {
  expect(nextOccurrence(due, recurrence, today)).toBe(next);
});

test('finds dates and repeats in plain text', () => {
  expect(findDay('call tomorrow', today)).toBe('2026-12-26');
  expect(findDay('send by Friday', today)).toBe('2027-01-01');
  expect(findDay('on 2027-02-03', today)).toBe('2027-02-03');
  expect(findDay('someday', today)).toBeUndefined();
  expect(findRecurrence('gym every Monday')).toBe('weekly');
  expect(findRecurrence('read daily')).toBe('daily');
  expect(findRecurrence('once')).toBe('none');
});

test('completing a repeating task extends or restarts its streak', () => {
  const habit = task({ recurrence: 'daily', dueDate: today, streak: 3 });
  const done = completeRecurring(habit, today);
  expect(done).toMatchObject({
    status: 'pending',
    dueDate: '2026-12-26',
    streak: 4,
  });
  expect(completeRecurring(done, today)).toEqual(done);
  expect(
    completeRecurring({ ...habit, dueDate: '2026-12-23' }, today).streak,
  ).toBe(1);
});

test('sorts open tasks into the day plan', () => {
  const old = now.getTime() - 8 * 24 * 60 * 60 * 1000;
  const plan = planDay(
    [
      task({ id: 1, dueDate: '2026-12-24' }),
      task({ id: 2, dueDate: today, priority: 'low' }),
      task({ id: 3, dueDate: today, priority: 'high' }),
      task({ id: 4, dueDate: '2026-12-31' }),
      task({ id: 5, dueDate: '2027-01-01' }),
      task({ id: 6, updatedAt: old }),
      task({ id: 7, dueDate: today, status: 'done' }),
    ],
    [
      note({ id: 1, createdAt: old }),
      note({ id: 2, createdAt: old, reviewedAt: 1 }),
      note({ id: 3, content: 'TODO: book train' }),
      note({ id: 4 }),
    ],
    now,
  );
  const ids = (items: { id: number }[]) => items.map(item => item.id);
  expect(ids(plan.overdue)).toEqual([1]);
  expect(ids(plan.dueToday)).toEqual([3, 2]);
  expect(plan.week.map(({ day }) => day)).toEqual(['2026-12-31']);
  expect(ids(plan.later)).toEqual([5]);
  expect(ids(plan.stalled)).toEqual([6]);
  expect(ids(plan.notesToReview)).toEqual([1, 3]);
  expect(needsAttention(plan)).toBe(6);
  expect(suggestActions(plan, ['What is due?'])).toHaveLength(3);
});

test('gives the agent the date and a bounded agenda', () => {
  const overdue = Array.from({ length: 7 }, (_, i) =>
    task({ id: i + 1, title: `Late ${i + 1}`, dueDate: '2026-12-20' }),
  );
  const agenda = agendaFor(planDay(overdue, [], now), now);
  expect(agenda).toContain('Friday, 2026-12-25, 09:05');
  expect(agenda).toContain('#5 Late 5');
  expect(agenda).not.toContain('Late 6');
  expect(agenda).toContain('and 2 more');
  expect(agendaFor(planDay([], [], now), now)).not.toContain('remind');
});

test('keeps schedule words out of titles only when they are trailing', () => {
  const title = (text: string) => draftTask(text, today).title;
  expect(title('stretch every day')).toBe('Stretch');
  expect(title('send report by Friday')).toBe('Send report');
  expect(title('pay rent on 2027-01-05')).toBe('Pay rent');
  expect(title('prepare tomorrow night dinner')).toBe(
    'Prepare tomorrow night dinner',
  );
  expect(title('tomorrow')).toBe('Tomorrow');
});

test('extracts action items from notes', () => {
  expect(
    extractTasks(
      'Trip ideas.\n- [ ] book hotel\n- [x] passport\nTODO: pay rent tomorrow\nWe need to call Sam. Nice weather.',
      today,
    ),
  ).toEqual([
    { title: 'Book hotel', recurrence: 'none' },
    { title: 'Pay rent', dueDate: '2026-12-26', recurrence: 'none' },
    { title: 'Call Sam', recurrence: 'none' },
  ]);
  expect(extractTasks('The movie was great', today)).toEqual([]);
});
