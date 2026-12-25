import { runAgent } from '../src/agent';
import { openModel } from '../src/local';
import { executeTool } from '../src/tools';

jest.mock('../src/local', () => ({ openModel: jest.fn() }));
jest.mock('../src/store', () => ({ libraryCount: async () => 0 }));
jest.mock('../src/tasks', () => ({ listTasks: async () => [] }));
jest.mock('../src/notes', () => ({ noteCount: async () => 0 }));
jest.mock('../src/tools', () => ({
  toolDefinitions: [{ type: 'function', function: { name: 'list_tasks' } }],
  executeTool: jest.fn(async () => ({ content: 'No tasks' })),
}));

type Round = { tokens: object[]; result: object };

const toolCall = {
  id: '1',
  function: { name: 'list_tasks', arguments: '{}' },
};
const release = jest.fn(async () => {});

function setup(rounds: Round[]) {
  const completion = jest.fn(
    async (_params: object, onToken: (token: object) => void) => {
      const round = rounds.shift()!;
      round.tokens.forEach(onToken);
      return round.result;
    },
  );
  (openModel as jest.Mock).mockResolvedValue({ completion, release });
  const events: string[] = [];
  const answer = runAgent([{ role: 'user', content: 'Hi' }], {
    onText: text => events.push(`text:${text}`),
    onStatus: label => events.push(`status:${label}`),
  });
  return { answer, completion, events };
}

beforeEach(() => jest.clearAllMocks());

test('streams an answer given while tools are available', async () => {
  const { answer, events } = setup([
    {
      tokens: [
        { token: 'Hel', content: 'Hel' },
        { token: 'lo', content: 'Hello' },
      ],
      result: { content: 'Hello' },
    },
  ]);
  expect((await answer).text).toBe('Hello');
  expect(events).toEqual([
    'status:Thinking',
    'status:Answering',
    'text:Hel',
    'text:Hello',
  ]);
  expect(release).toHaveBeenCalledTimes(1);
});

test('never shows tool call markup and clears text that precedes a call', async () => {
  const { answer, events } = setup([
    {
      tokens: [
        { token: 'Checking', content: 'Checking' },
        { token: '<tool_call>', content: 'Checking' },
        { token: '{"name"' },
      ],
      result: { content: 'Checking', tool_calls: [toolCall] },
    },
    {
      tokens: [{ token: 'None', content: 'None' }],
      result: { content: 'None' },
    },
  ]);
  expect((await answer).text).toBe('None');
  expect(executeTool).toHaveBeenCalledWith('list_tasks', '{}');
  expect(events.filter(event => event.startsWith('text:'))).toEqual([
    'text:Checking',
    'text:',
    'text:None',
  ]);
});

test('streams the forced final round without tools', async () => {
  const useTool = {
    tokens: [{ token: '<tool_call>', content: '' }],
    result: { content: '', tool_calls: [toolCall] },
  };
  const { answer, completion, events } = setup([
    useTool,
    useTool,
    {
      tokens: [{ token: 'Done', content: 'Done' }],
      result: { content: 'Done' },
    },
  ]);
  expect((await answer).text).toBe('Done');
  expect(completion.mock.calls[2][0]).not.toHaveProperty('tools');
  expect(events.filter(event => event.startsWith('text:'))).toEqual([
    'text:Done',
  ]);
});
