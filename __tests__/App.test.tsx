import React from 'react';
import { Alert, Share, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import App from '../App';
import * as history from '../src/history';
import { listNotes } from '../src/notes';
import { createTask, listTasks } from '../src/tasks';

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaProvider: View, SafeAreaView: View };
});
jest.mock('react-native-fs', () => ({}));
jest.mock('../src/local', () => ({
  installedModel: async () =>
    mockInstalled ? { name: 'model.gguf', size: 1 } : null,
  cancelled: () => false,
  recoverInterruptedImports: async () => [],
}));
jest.mock('../src/agent', () => ({
  runAgent: async () => ({ text: 'Answer', sources: [], toolUses: [] }),
}));
jest.mock('../src/store', () => ({
  libraryCount: async () => 1,
  listDocumentSources: async () => [{ name: 'plan.md', count: 1 }],
  documentTexts: async () => [],
  getDocumentPassages: async () => [
    { id: 'p', source: 'plan.md · 1', text: 'Launch in May' },
  ],
}));

const { resetDatabases } = require('@op-engineering/op-sqlite');
let mockInstalled = true;
let older: number;
let recent: number;

let app: renderer.ReactTestRenderer;
const shows = (text: string) =>
  app.root
    .findAllByType(Text)
    .some(node => [node.props.children].flat().join('').includes(text));

async function settle() {
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 5));
  });
}

async function press(label: string) {
  const target = app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      (node.props.label === label ||
        node.props.accessibilityLabel === label ||
        (node.props.accessibilityRole !== undefined &&
          node.findAll(child => child.props.children === label).length > 0 &&
          node.props.label === undefined)),
  );
  await act(async () => target.props.onPress());
  await settle();
}

async function sendMessage(text: string) {
  const input = app.root.findByProps({ placeholder: 'Ask a question…' });
  await act(async () => input.props.onChangeText(text));
  await press('Send');
}

async function pressFirst(label: string) {
  await act(async () => app.root.findAllByProps({ label })[0].props.onPress());
  await settle();
}

async function launch() {
  await act(async () => {
    app = renderer.create(<App />);
  });
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 20));
  });
}

beforeEach(async () => {
  resetDatabases();
  mockInstalled = true;
  await history.initHistory();
  older = await history.createConversation('Older');
  await history.saveMessage(older, { role: 'user', text: 'Old message' });
  recent = await history.createConversation('Recent');
  await history.saveMessage(recent, { role: 'user', text: 'New message' });
  await launch();
});
afterEach(async () => {
  await act(async () => app.unmount());
  jest.restoreAllMocks();
});

test('continues the most recent chat after launch', async () => {
  expect(shows('New message')).toBe(true);
  await sendMessage('More');
  expect(await history.listConversations()).toHaveLength(2);
  expect((await history.loadMessages(recent)).map(m => m.text)).toEqual([
    'New message',
    'More',
    'Answer',
  ]);
});

test('starts a new chat without deleting the previous one', async () => {
  await press('New chat');
  expect(shows('New message')).toBe(false);
  await sendMessage('Hello');
  expect((await history.listConversations()).map(c => c.title)).toEqual([
    'Hello',
    'Recent',
    'Older',
  ]);
  expect(await history.loadMessages(recent)).toHaveLength(1);
});

test('opens and shares another chat from history', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({} as any);
  await press('History');
  await pressFirst('Share');
  expect(share.mock.calls[0][0]).toMatchObject({ title: 'Recent' });
  await press('Open Older');
  expect(shows('Old message')).toBe(true);
});

test('deletes the open chat only after confirmation', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await press('History');
  await pressFirst('Delete');
  expect(await history.listConversations()).toHaveLength(2);
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  expect((await history.listConversations()).map(c => c.id)).toEqual([older]);
  await press('Chat');
  expect(shows('New message')).toBe(false);
});

test('captures and completes tasks, and turns notes into tasks', async () => {
  await press('Today');
  const input = () =>
    app.root.findByProps({ accessibilityLabel: 'Quick capture' });
  await act(async () => input().props.onChangeText('Stretch every day'));
  await press('Add task');
  expect((await listTasks())[0]).toMatchObject({ recurrence: 'daily' });
  await pressFirst('Done');
  expect((await listTasks())[0]).toMatchObject({
    status: 'pending',
    streak: 1,
  });
  await act(async () => input().props.onChangeText('Remind me to call Sam'));
  await press('Save note');
  await pressFirst('Make task');
  expect((await listTasks()).map(task => task.title)).toContain('Call Sam');
  expect((await listNotes())[0].reviewedAt).not.toBeNull();
});

test('searches and opens the matching chat', async () => {
  await createTask({ title: 'Unrelated' });
  await press('Search');
  const input = app.root.findByProps({ placeholder: 'Search everything…' });
  await act(async () => input.props.onChangeText('old message'));
  await act(async () => input.props.onSubmitEditing());
  expect(shows('Older')).toBe(true);
  const hit = app.root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.props.children === 'Older').length > 0,
  );
  await act(async () => hit.props.onPress());
  expect(shows('Old message')).toBe(true);
});

test('comments on a document passage', async () => {
  await press('Library');
  await pressFirst('Open');
  expect(shows('Launch in May')).toBe(true);
  await pressFirst('Comment');
  const input = app.root.findByProps({ accessibilityLabel: 'Comment' });
  await act(async () => input.props.onChangeText('Check date'));
  await pressFirst('Save');
  expect(shows('Check date')).toBe(true);
});

test('guides setup when no model is installed', async () => {
  await act(async () => app.unmount());
  resetDatabases();
  mockInstalled = false;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await launch();
  await pressFirst('Download a chat model');
  expect(alert.mock.calls[0][1]).toContain('huggingface.co');
});
