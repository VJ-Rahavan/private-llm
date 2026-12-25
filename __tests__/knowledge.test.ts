import {
  deleteAnnotations,
  initAnnotations,
  listAnnotations,
  saveAnnotation,
} from '../src/annotations';
import { documentMarkdown, joinPassages } from '../src/export';
import { createConversation, initHistory, saveMessage } from '../src/history';
import { initNotes, saveNote } from '../src/notes';
import { searchEverything, snippetFor } from '../src/search';
import {
  deleteDocument,
  getDocumentPassages,
  listDocumentSources,
} from '../src/store';
import { createTask, initTasks, listTasks, updateTask } from '../src/tasks';
import { executeTool } from '../src/tools';
import { linkTopics } from '../src/topics';

jest.mock('react-native-fs', () => ({}));
jest.mock('llama.rn', () => ({}));
jest.mock('@react-native-documents/picker', () => ({}));
jest.mock('@react-native-rag/op-sqlite', () => ({}));
jest.mock('react-native-rag', () => ({}));

const { rawDatabase, resetDatabases } = require('@op-engineering/op-sqlite');

function addPassages(name: string, texts: string[]) {
  const database = rawDatabase('offline-ai-rag');
  database.exec(
    'CREATE TABLE IF NOT EXISTS vectors (id TEXT PRIMARY KEY, document TEXT, metadata TEXT)',
  );
  texts.forEach((text, i) =>
    database
      .prepare('INSERT INTO vectors VALUES (?, ?, ?)')
      .run(
        `${name}-${i}`,
        text,
        JSON.stringify({ source: `${name} · ${i + 1}` }),
      ),
  );
}

beforeEach(async () => {
  resetDatabases();
  await Promise.all([
    initTasks(),
    initNotes(),
    initHistory(),
    initAnnotations(),
  ]);
});

test('upgrades tasks and notes saved by the previous version', async () => {
  resetDatabases();
  rawDatabase('offline-ai-tasks').exec(`CREATE TABLE tasks (
    id INTEGER PRIMARY KEY, title TEXT, details TEXT DEFAULT '', priority TEXT DEFAULT 'medium',
    status TEXT DEFAULT 'pending', due_date TEXT, created_at INTEGER, updated_at INTEGER);
    INSERT INTO tasks (title, created_at, updated_at) VALUES ('Kept', 1, 1)`);
  await initTasks();
  await initTasks();
  expect(await listTasks()).toEqual([
    expect.objectContaining({ title: 'Kept', recurrence: 'none', streak: 0 }),
  ]);
});

test('repeating tasks stay open after completion', async () => {
  const { id, dueDate } = await createTask({
    title: 'Stretch',
    recurrence: 'daily',
  });
  const updated = await updateTask(id, { status: 'done' });
  expect(updated).toMatchObject({ status: 'pending', streak: 1 });
  expect(updated!.dueDate! > dueDate!).toBe(true);
  expect(await updateTask(99, { status: 'done' })).toBeNull();
});

test('searches every kind of saved item', async () => {
  await createTask({ title: 'Renew passport' });
  await saveNote({ content: 'Passport photos are in the drawer' });
  const chat = await createConversation('Travel');
  await saveMessage(chat, { role: 'user', text: 'Where is my passport?' });
  addPassages('travel.md', ['A passport must be valid for six months.']);
  const hits = await searchEverything('passport');
  expect(hits.map(hit => hit.kind).sort()).toEqual([
    'chat',
    'document',
    'note',
    'task',
  ]);
  expect(hits.find(hit => hit.kind === 'chat')).toMatchObject({
    id: String(chat),
    title: 'Travel',
  });
  const forAgent = await searchEverything('passport', { answersOnly: true });
  expect(forAgent.some(hit => hit.kind === 'chat')).toBe(false);
  expect(await searchEverything('%')).toEqual([]);
});

test('shows note tags as plain text', async () => {
  await saveNote({ content: 'Blue paint' });
  await saveNote({ content: 'Blue door', tags: ['home', 'diy'] });
  const hits = await searchEverything('blue');
  expect(hits.map(hit => hit.snippet)).toEqual([
    'Blue door home, diy',
    'Blue paint',
  ]);
});

test('shortens snippets around the match', () => {
  const snippet = snippetFor(
    'a '.repeat(100) + 'target ' + 'b '.repeat(200),
    new Set(['target']),
  );
  expect(snippet).toMatch(/^….*target.*…$/);
});

test('lists, orders and deletes documents by exact name', async () => {
  addPassages(
    'a_b.txt',
    Array.from({ length: 11 }, (_, i) => `part ${i + 1}`),
  );
  addPassages('axb.txt', ['other']);
  expect(await listDocumentSources()).toEqual(
    expect.arrayContaining([
      { name: 'a_b.txt', count: 11 },
      { name: 'axb.txt', count: 1 },
    ]),
  );
  const passages = await getDocumentPassages('a_b.txt');
  expect(passages.map(p => p.text).slice(-2)).toEqual(['part 10', 'part 11']);
  await deleteDocument('a_b.txt');
  expect(await listDocumentSources()).toEqual([{ name: 'axb.txt', count: 1 }]);
});

test('stores annotations, shares them with the agent, and exports them', async () => {
  addPassages('plan.md', ['Launch in May.']);
  const source = 'plan.md · 1';
  await saveAnnotation('plan.md', source, {
    highlighted: true,
    comment: 'Confirm date',
  });
  const annotations = await listAnnotations('plan.md');
  const { content } = await executeTool('get_document', '{"name":"plan.md"}');
  expect(content).toContain('User comment: Confirm date');
  expect(
    documentMarkdown(
      'plan.md',
      await getDocumentPassages('plan.md'),
      annotations,
    ),
  ).toContain('> Launch in May.\n\nConfirm date');
  await saveAnnotation('plan.md', source, { highlighted: false, comment: '' });
  expect((await listAnnotations('plan.md')).size).toBe(0);
  await deleteAnnotations('plan.md');
});

test('joins overlapping passages without repeating text', () => {
  expect(
    joinPassages(['One two three four five', 'three four five six', 'Seven']),
  ).toBe('One two three four five six\n\nSeven');
});

test('validates dates and reports changes through the tools', async () => {
  const bad = await executeTool(
    'create_task',
    '{"title":"Pay","due_date":"next week"}',
  );
  expect(bad.content).toContain('Error');
  expect(await listTasks()).toEqual([]);
  const made = await executeTool(
    'create_task',
    '{"title":"Pay","due_date":"2027-01-05","repeat":"monthly"}',
  );
  expect(made.content).toContain('due 2027-01-05 repeats monthly');
  const moved = await executeTool(
    'update_task',
    '{"id":1,"due_date":"2027-01-09"}',
  );
  expect(moved.content).toContain('due 2027-01-09');
  expect((await executeTool('update_task', '{"id":1}')).content).toContain(
    'no valid changes',
  );
  expect(
    (await executeTool('save_note', '{"content":"Remind me to water plants"}'))
      .content,
  ).toContain('Water plants');
});

test('links notes, tasks and documents that share a topic', () => {
  const topics = linkTopics([
    { key: 'n1', kind: 'note', label: '', text: 'Garden soil', tags: ['home'] },
    { key: 't1', kind: 'task', label: '', text: 'Buy soil with compost' },
    { key: 'd1', kind: 'document', label: '', text: 'Compost guide with soil' },
    { key: 'n2', kind: 'note', label: '', text: 'Piano', tags: ['Home'] },
  ]);
  const members = Object.fromEntries(
    topics.map(topic => [topic.name, topic.items.map(item => item.key)]),
  );
  expect(members).toEqual({
    soil: ['n1', 't1', 'd1'],
    compost: ['t1', 'd1'],
    home: ['n1', 'n2'],
  });
});
