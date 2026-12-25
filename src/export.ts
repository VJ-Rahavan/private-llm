import { Platform, Share } from 'react-native';
import type { Annotation } from './annotations';
import type { StoredMessage } from './history';
import type { Note } from './notes';
import type { Passage } from './rag';

const LONGEST_OVERLAP = 200;
const SHORTEST_OVERLAP = 12;
const ANDROID_SHARE_LIMIT = 200_000;

export function conversationMarkdown(
  title: string,
  messages: StoredMessage[],
): string {
  return [
    `# ${title}`,
    ...messages.map(
      message =>
        `**${message.role === 'user' ? 'You' : 'Assistant'}**\n\n${
          message.text
        }` +
        (message.sources?.length
          ? '\n\n' +
            message.sources
              .map((source, i) => `[${i + 1}] ${source.source}`)
              .join('\n')
          : ''),
    ),
  ].join('\n\n');
}

export function notesMarkdown(notes: Note[]): string {
  return [
    '# Notes',
    ...notes.map(
      note =>
        `## ${new Date(note.createdAt).toLocaleDateString()}\n\n${
          note.content
        }` + (note.tags.length ? `\n\nTags: ${note.tags.join(', ')}` : ''),
    ),
  ].join('\n\n');
}

export function joinPassages(texts: string[]): string {
  return texts.reduce((joined, text) => {
    const longest = Math.min(LONGEST_OVERLAP, joined.length, text.length);
    for (let size = longest; size >= SHORTEST_OVERLAP; size--)
      if (joined.endsWith(text.slice(0, size)))
        return joined + text.slice(size);
    return joined ? `${joined}\n\n${text}` : text;
  }, '');
}

export function documentMarkdown(
  name: string,
  passages: Passage[],
  annotations: Map<string, Annotation>,
): string {
  const marked = passages.filter(passage => annotations.has(passage.source));
  return [
    `# ${name}`,
    joinPassages(passages.map(passage => passage.text)),
    ...(marked.length ? ['# Highlights and comments'] : []),
    ...marked.map(passage => {
      const quote = passage.text.replace(/^/gm, '> ');
      const { comment } = annotations.get(passage.source)!;
      return comment ? `${quote}\n\n${comment}` : quote;
    }),
  ].join('\n\n');
}

export async function shareMarkdown(
  title: string,
  message: string,
): Promise<void> {
  if (Platform.OS === 'android' && message.length > ANDROID_SHARE_LIMIT)
    throw new Error('This is too long to share from Android.');
  await Share.share({ title, message });
}
