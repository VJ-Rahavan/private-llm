import { listNotes } from './notes';
import { documentTexts } from './store';
import { listTasks } from './tasks';

const TOPICS = 12;
const NOTES = 200;
const MIN_TERM_LENGTH = 4;
const COMMON_SHARE = 0.6;

const commonWords = new Set(
  (
    'about above after again also always another around away back because been before being below between both ' +
    'came cannot come could daily does doing done down during each else even every find first from gave give goes ' +
    'going good great have having here however into just keep know last least less like list long look made make ' +
    'many might more most much must need never next note notes only other over part perhaps please quite rather ' +
    'really remember remind said same seem should show since some something still such sure take task tasks than ' +
    'that their them then there these they thing things think this those through time today todo tomorrow under ' +
    'until update upon used using very want week weekly well were what when where which while will with within ' +
    'without would year your'
  ).split(' '),
);

export type TopicItem = {
  key: string;
  kind: 'note' | 'task' | 'document';
  label: string;
  text: string;
  tags?: string[];
};

export type Topic = { name: string; items: TopicItem[] };

export function linkTopics(items: TopicItem[]): Topic[] {
  const byName = new Map<string, Map<string, TopicItem>>();
  const tagNames = new Set<string>();
  const link = (name: string, item: TopicItem) =>
    byName.set(name, (byName.get(name) ?? new Map()).set(item.key, item));
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const name = tag.toLowerCase().trim();
      if (!name) continue;
      tagNames.add(name);
      link(name, item);
    }
    for (const word of item.text.toLowerCase().match(/\p{L}+/gu) ?? [])
      if (word.length >= MIN_TERM_LENGTH && !commonWords.has(word))
        link(word, item);
  }
  const limit = Math.max(3, items.length * COMMON_SHARE);
  const seen = new Set<string>();
  return [...byName]
    .map(([name, linked]) => ({ name, items: [...linked.values()] }))
    .filter(
      topic =>
        topic.items.length > 1 &&
        (tagNames.has(topic.name) || topic.items.length <= limit),
    )
    .map(topic => ({
      topic,
      score:
        topic.items.length *
        new Set(topic.items.map(item => item.kind)).size *
        (tagNames.has(topic.name) ? 2 : 1),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.topic.name.length - a.topic.name.length ||
        a.topic.name.localeCompare(b.topic.name),
    )
    .map(({ topic }) => topic)
    .filter(topic => {
      const members = topic.items
        .map(item => item.key)
        .sort()
        .join();
      return !seen.has(members) && seen.add(members);
    })
    .slice(0, TOPICS);
}

export async function loadTopics(): Promise<Topic[]> {
  const [notes, tasks, documents] = await Promise.all([
    listNotes(NOTES),
    listTasks(),
    documentTexts(),
  ]);
  return linkTopics([
    ...notes.map(note => ({
      key: `note:${note.id}`,
      kind: 'note' as const,
      label: note.content.slice(0, 80),
      text: note.content,
      tags: note.tags,
    })),
    ...tasks
      .filter(task => task.status !== 'done')
      .map(task => ({
        key: `task:${task.id}`,
        kind: 'task' as const,
        label: task.title,
        text: `${task.title} ${task.details}`,
      })),
    ...documents.map(({ name, text }) => ({
      key: `document:${name}`,
      kind: 'document' as const,
      label: name,
      text,
    })),
  ]);
}
