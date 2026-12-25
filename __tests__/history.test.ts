import {
  createConversation,
  deleteConversation,
  initHistory,
  listConversations,
  loadMessages,
  renameConversation,
  saveMessage,
  titleFrom,
} from '../src/history';

const { DatabaseSync } = require('node:sqlite');
let mockDatabase: any;

jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => {
    const execute = async (sql: string, params: unknown[] = []) => {
      const statement = mockDatabase.prepare(sql);
      if (/^\s*(SELECT|PRAGMA)/i.test(sql))
        return { rows: statement.all(...params) };
      const { lastInsertRowid } = statement.run(...params);
      return { rows: [], insertId: Number(lastInsertRowid) };
    };
    return {
      execute,
      close: () => {},
      transaction: async (task: (tx: object) => Promise<void>) => {
        mockDatabase.exec('BEGIN');
        try {
          await task({ execute });
          mockDatabase.exec('COMMIT');
        } catch (error) {
          mockDatabase.exec('ROLLBACK');
          throw error;
        }
      },
    };
  },
}));

beforeEach(() => {
  mockDatabase = new DatabaseSync(':memory:');
});
afterEach(() => mockDatabase.close());

test('moves messages from the single-chat version into one conversation', async () => {
  mockDatabase.exec(`CREATE TABLE chat_messages (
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
