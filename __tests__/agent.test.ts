import { runAgent } from '../src/agent';
import { openModel } from '../src/local';
import { executeTool } from '../src/tools';

jest.mock('../src/local', () => ({ openModel: jest.fn() }));
jest.mock('../src/store', () => ({
  listDocumentSources: async () => mockDocuments,
}));
jest.mock('../src/tasks', () => ({ listTasks: async () => [] }));
jest.mock('../src/tools', () => ({
  toolDefinitions: [{ type: 'function', function: { name: 'list_tasks' } }],
  executeTool: jest.fn(async () => ({ content: 'No tasks' })),
}));

let mockDocuments: { name: string; count: number }[] = [];

type Round = { tokens: object[]; result: object };

const toolCall = {
  id: '1',
  function: { name: 'list_tasks', arguments: '{}' },
};
const release = jest.fn(async () => {});

function setup(rounds: Round[], question = 'Finish my tasks') {
  const completion = jest.fn(
    async (_params: object, onToken: (token: object) => void) => {
      const round = rounds.shift()!;
      round.tokens.forEach(onToken);
      return round.result;
    },
  );
  (openModel as jest.Mock).mockResolvedValue({ completion, release });
  const events: string[] = [];
  const answer = runAgent([{ role: 'user', content: question }], {
    onText: text => events.push(`text:${text}`),
    onStatus: label => events.push(`status:${label}`),
  });
  return { answer, completion, events };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDocuments = [];
});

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

test('looks up documents before the model runs, without offering tools', async () => {
  mockDocuments = [{ name: 'garden.md', count: 1 }];
  (executeTool as jest.Mock).mockResolvedValueOnce({
    content: 'x'.repeat(9000),
    passages: [{ id: '1', source: 'garden.md · 1', text: 'Plant in May' }],
  });
  const { answer, completion } = setup(
    [{ tokens: [], result: { content: 'In May [1]' } }],
    'What do my documents say about tomatoes?',
  );
  expect(await answer).toMatchObject({
    text: 'In May [1]',
    sources: [{ source: 'garden.md · 1', text: 'Plant in May' }],
    toolUses: [{ name: 'search_documents' }],
  });
  const params = completion.mock.calls[0][0] as any;
  expect(params).not.toHaveProperty('tools');
  const lookup = params.messages[params.messages.length - 1];
  expect(lookup.role).toBe('tool');
  expect(lookup.content.length).toBeLessThan(5100);
});

test('answers small talk without tools', async () => {
  const { answer, completion } = setup(
    [{ tokens: [], result: { content: 'Hello' } }],
    'Hi there',
  );
  await answer;
  expect(completion.mock.calls[0][0]).not.toHaveProperty('tools');
  expect(executeTool).not.toHaveBeenCalled();
});

test('gives an id to tool calls that the model returns without one', async () => {
  const { answer, completion } = setup([
    {
      tokens: [],
      result: {
        content: null,
        tool_calls: [
          { id: null, function: { name: 'list_tasks', arguments: '{}' } },
        ],
      },
    },
    { tokens: [], result: { content: 'Done' } },
  ]);
  expect((await answer).text).toBe('Done');
  const { messages } = completion.mock.calls[1][0] as any;
  const [request, reply] = messages.slice(-2);
  expect(request.content).toBe('');
  expect(request.tool_calls[0].id).toEqual(expect.any(String));
  expect(reply.tool_call_id).toBe(request.tool_calls[0].id);
});
