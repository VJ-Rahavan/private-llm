import { describeError, formatBytes, headerProblem } from '../src/modelErrors';

const header = (magic: string, version: number, tensors: number) =>
  magic +
  String.fromCharCode(version, 0, 0, 0, tensors, 0, 0, 0) +
  '\0'.repeat(12);

test('accepts a supported GGUF header', () => {
  expect(headerProblem(header('GGUF', 3, 5))).toBeNull();
});

test.each([
  ['', 'incomplete'],
  [header('<!DO', 3, 5), 'not a valid GGUF'],
  [header('GGUF', 1, 5), 'old format'],
  [header('GGUF', 3, 0), 'no model weights'],
])('explains an unusable header', (bytes, reason) => {
  expect(headerProblem(bytes)).toContain(reason);
});

test('turns native failures into actionable messages', () => {
  expect(describeError(new Error('Context is full'))).toContain('new chat');
  expect(describeError(new Error('ENOSPC: write'))).toContain('storage');
  expect(describeError('other')).toBe('other');
});

test('formats sizes', () => {
  expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
  expect(formatBytes(20_000_000)).toBe('20 MB');
});
