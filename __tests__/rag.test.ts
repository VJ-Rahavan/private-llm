import { contextFor, Passage } from '../src/rag';

test('formats retrieved passages with stable citation numbers', () => {
  const passages: Passage[] = [
    { id: 'a', source: 'notes.txt · 1', text: 'First passage' },
    { id: 'b', source: 'notes.txt · 2', text: 'Second passage' },
  ];
  expect(contextFor(passages)).toBe(
    '[1] notes.txt · 1\nFirst passage\n\n[2] notes.txt · 2\nSecond passage',
  );
  expect(contextFor([])).toBe('');
});
