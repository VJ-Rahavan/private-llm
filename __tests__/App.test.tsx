import React from 'react';
import { Alert } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import App from '../App';
import * as history from '../src/history';

let mockSaved: { id: number; title: string; updatedAt: number }[] = [];

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaProvider: View, SafeAreaView: View };
});
jest.mock('react-native-fs', () => ({ exists: async () => true }));
jest.mock('../src/local', () => ({
  paths: {},
  cancelled: () => false,
  recoverInterruptedImports: async () => [],
}));
jest.mock('../src/agent', () => ({
  runAgent: async () => ({ text: 'Answer', sources: [], toolUses: [] }),
}));
jest.mock('../src/tasks', () => ({ initTasks: async () => {} }));
jest.mock('../src/notes', () => ({ initNotes: async () => {} }));
jest.mock('../src/store', () => ({ libraryCount: async () => 0 }));
jest.mock('../src/insights', () => ({
  initInsights: async () => {},
  shouldShowBriefing: async () => false,
  buildPlanningPrompt: () => 'Plan',
}));
jest.mock('../src/history', () => ({
  initHistory: jest.fn(async () => {}),
  listConversations: jest.fn(async () => [...mockSaved]),
  loadMessages: jest.fn(async (id: number) => [
    { role: 'user', text: `Message in ${id}` },
  ]),
  createConversation: jest.fn(async (title: string) => {
    mockSaved.unshift({ id: 9, title, updatedAt: 9 });
    return 9;
  }),
  saveMessage: jest.fn(async () => {}),
  renameConversation: jest.fn(async () => {}),
  deleteConversation: jest.fn(async (id: number) => {
    mockSaved = mockSaved.filter(c => c.id !== id);
  }),
}));

let app: renderer.ReactTestRenderer;
const shows = (text: string) => JSON.stringify(app.toJSON()).includes(text);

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
}

async function sendMessage(text: string) {
  const input = app.root.findByProps({ placeholder: 'Ask a question…' });
  await act(async () => input.props.onChangeText(text));
  await press('Send');
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockSaved = [
    { id: 2, title: 'Recent', updatedAt: 2 },
    { id: 1, title: 'Older', updatedAt: 1 },
  ];
  await act(async () => {
    app = renderer.create(<App />);
  });
});
afterEach(async () => {
  await act(async () => app.unmount());
});

test('continues the most recent chat after launch', async () => {
  expect(shows('Message in 2')).toBe(true);
  await sendMessage('More');
  expect(history.createConversation).not.toHaveBeenCalled();
  expect(history.saveMessage).toHaveBeenLastCalledWith(
    2,
    expect.objectContaining({ role: 'assistant', text: 'Answer' }),
  );
});

test('starts a new chat without deleting the previous one', async () => {
  await press('New chat');
  expect(shows('Message in 2')).toBe(false);
  await sendMessage('Hello');
  expect(history.createConversation).toHaveBeenCalledWith('Hello');
  expect(history.saveMessage).toHaveBeenCalledTimes(2);
  expect(history.saveMessage).toHaveBeenCalledWith(9, {
    role: 'user',
    text: 'Hello',
  });
  expect(history.deleteConversation).not.toHaveBeenCalled();
});

test('opens another chat from history', async () => {
  await press('History');
  await press('Open Older');
  expect(shows('Message in 1')).toBe(true);
});

test('deletes the open chat only after confirmation', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await press('History');
  await act(async () =>
    app.root.findAllByProps({ label: 'Delete' })[0].props.onPress(),
  );
  expect(history.deleteConversation).not.toHaveBeenCalled();
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  expect(history.deleteConversation).toHaveBeenCalledWith(2);
  expect(shows('Recent')).toBe(false);
  await press('Chat');
  expect(shows('Message in 2')).toBe(false);
});
