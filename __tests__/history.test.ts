import {
  createConversation,
  deleteConversation,
  frequentPrompts,
  initHistory,
  listConversations,
  loadMessages,
  renameConversation,
  saveMessage,
  titleFrom,
} from '../src/history';

const { rawDatabase, resetDatabases } = require('@op-engineering/op-sqlite');

beforeEach(resetDatabases);

test('moves messages from the single-chat version into one conversation', async () => {
  rawDatabase('offline-ai-history').exec(`CREATE TABLE chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, content TEXT NOT NULL,
    sources TEXT, tool_uses TEXT, created_at INTEGER NOT NULL);
    INSERT INTO chat_messages (role, content, created_at)
    VALUES ('user', 'Plan my trip', 10), ('assistant', 'Sure', 20)`);
  await initHistory();
  await initHistory();
  const saved = await listConversations();
  expect(saved).toEqual([{ id: 1, title: 'Plan my trip', updatedAt: 20 }]);
  expect((await loadMessages(1)).map(m => m.text)).toEqual([
    'Plan my trip',
    'Sure',
  ]);
});

test('starts empty on a new install', async () => {
  await initHistory();
  expect(await listConversations()).toEqual([]);
});

test('keeps conversations separate through rename and delete', async () => {
  await initHistory();
  const first = await createConversation('First');
  const second = await createConversation('Second');
  const toolUses = [{ name: 'list_tasks', args: {}, result: 'None' }];
  await saveMessage(first, { role: 'user', text: 'one' });
  await saveMessage(second, { role: 'assistant', text: 'two', toolUses });
  await renameConversation(second, '  Renamed  ');
  await deleteConversation(first);
  expect((await listConversations()).map(c => c.title)).toEqual(['Renamed']);
  expect(await loadMessages(first)).toEqual([]);
  expect(await loadMessages(second)).toEqual([
    { role: 'assistant', text: 'two', sources: undefined, toolUses },
  ]);
});

test('lists the most recently used conversation first', async () => {
  const clock = jest.spyOn(Date, 'now');
  await initHistory();
  clock.mockReturnValue(1);
  const older = await createConversation('Older');
  clock.mockReturnValue(2);
  await createConversation('Newer');
  clock.mockReturnValue(3);
  await saveMessage(older, { role: 'user', text: 'again' });
  clock.mockRestore();
  expect((await listConversations()).map(c => c.title)).toEqual([
    'Older',
    'Newer',
  ]);
});

test('builds short single-line titles', () => {
  expect(titleFrom(' a\n b ')).toBe('a b');
  expect(titleFrom('  ')).toBe('Untitled chat');
  expect(titleFrom('x'.repeat(60))).toBe('x'.repeat(48) + '…');
});

test('suggests only short prompts that were asked more than once', async () => {
  await initHistory();
  const id = await createConversation('Chat');
  for (const text of ['What is due?', 'what is due?', 'Only asked once'])
    await saveMessage(id, { role: 'user', text });
  expect(await frequentPrompts()).toHaveLength(1);
});
