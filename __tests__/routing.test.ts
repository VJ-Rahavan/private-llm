import { buildBriefingPrompt, buildPlanningPrompt } from '../src/insights';
import { planLookups, relevantTools } from '../src/routing';

const documents = ['garden.md', 'lease.txt'];
const names = (question: string, library = documents) =>
  planLookups(question, library).map(call => call.name);
const offered = (question: string, library = documents) => [
  ...relevantTools(
    [question],
    planLookups(question, library),
    library.length > 0,
  ),
];

test.each([
  ['What do my documents say about tomatoes?', ['search_documents']],
  ['Summarize the lease', ['get_document']],
  ['When does the garden need water?', ['search_documents']],
  ['Show me all my tasks.', ['list_tasks']],
  [buildBriefingPrompt(), ['list_tasks']],
  [buildPlanningPrompt(), ['list_tasks']],
  ['Summarize my recent notes.', ['list_notes']],
  ['Add a task to call Sam', []],
  ['Hello', []],
])('plans lookups for "%s"', (question, expected) => {
  expect(names(question)).toEqual(expected);
});

test('reads the only document in full for a summary', () => {
  expect(
    planLookups('Summarize the key points in my documents.', ['garden.md']),
  ).toEqual([{ name: 'get_document', args: { name: 'garden.md' } }]);
  expect(names('What do my documents say?', [])).toEqual([]);
});

test('offers only tools that fit the request', () => {
  expect(offered('Hello')).toEqual([]);
  expect(offered('Show me all my tasks.')).toEqual([]);
  expect(offered('Remind me to call Sam tomorrow')).toContain('create_task');
  expect(offered('Note: buy a red bike')).toContain('save_note');
  expect(offered('What is 15 * 24?')).toEqual(['calculate']);
  expect(offered('Where did I put the key?')).toEqual(['search_everything']);
  expect(offered('Add a task from my documents')).toEqual(
    expect.arrayContaining(['create_task', 'search_documents']),
  );
});
