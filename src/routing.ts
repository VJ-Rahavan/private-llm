import { findDay, findRecurrence } from './dates';

export type PlannedCall = { name: string; args: Record<string, unknown> };

const patterns = {
  documents:
    /\b(documents?|docs?|files?|library|passages?|pdf|handbook|manual)\b/i,
  tasks:
    /\b(tasks?|to-?dos?|remind|reminders?|due|overdue|deadlines?|schedule|reschedule|habits?|plan|briefing|agenda|today|tonight|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day|every (day|week|month)|finish(ed)?|complete[d]?|done)\b/i,
  notes: /\b(notes?|ideas?|thoughts?|jot|write down|remember|save)\b/i,
  math: /\d\s*[-+*/%x×÷]\s*\d|\b(calculate|percent|percentage|multiply|divide|sum of|total of)\b|%/i,
  recall:
    /\b(find|search|look up|where|earlier|previously|did i|have i|last time)\b/i,
  change:
    /\b(add|create|make|new|remind me|save|note:|update|change|move|postpone|reschedule|mark|finish(ed)?|complete[d]?|delete|set|schedule|jot|write down|remember)\b|^\s*note\b/i,
  summary: /\b(summar\w*|overview|key points|main points|gist|recap)\b/i,
  review: /\b(my|all|list|show|view|what|which|any|plan|briefing|summar\w*)\b/i,
};

const toolGroups: { pattern: RegExp; tools: string[] }[] = [
  {
    pattern: patterns.documents,
    tools: ['search_documents', 'list_documents', 'get_document'],
  },
  {
    pattern: patterns.tasks,
    tools: ['create_task', 'list_tasks', 'update_task'],
  },
  { pattern: patterns.notes, tools: ['save_note', 'list_notes'] },
  { pattern: patterns.math, tools: ['calculate'] },
  { pattern: /\b(time ?zone|utc)\b/i, tools: ['get_current_datetime'] },
  { pattern: patterns.recall, tools: ['search_everything'] },
];

function mentionedDocument(
  question: string,
  documents: string[],
): string | undefined {
  const lower = question.toLowerCase();
  return documents.find(name => {
    const bare = name.replace(/\.[^.]+$/, '').toLowerCase();
    return (
      lower.includes(name.toLowerCase()) ||
      (bare.length > 3 && lower.includes(bare))
    );
  });
}

export function planLookups(
  question: string,
  documents: string[],
): PlannedCall[] {
  const calls: PlannedCall[] = [];
  const named = mentionedDocument(question, documents);
  if (
    documents.length &&
    (named !== undefined || patterns.documents.test(question))
  ) {
    const whole = named ?? (documents.length === 1 ? documents[0] : undefined);
    calls.push(
      whole !== undefined && patterns.summary.test(question)
        ? { name: 'get_document', args: { name: whole } }
        : { name: 'search_documents', args: { query: question } },
    );
  }
  if (patterns.change.test(question) || !patterns.review.test(question))
    return calls;
  if (
    /\b(tasks?|to-?dos?|due|overdue|habits?|agenda|briefing|plan my)\b/i.test(
      question,
    )
  )
    calls.push({ name: 'list_tasks', args: {} });
  if (/\bnotes\b/i.test(question)) calls.push({ name: 'list_notes', args: {} });
  return calls;
}

export function relevantTools(
  recentQuestions: string[],
  lookups: PlannedCall[],
  hasDocuments: boolean,
): Set<string> {
  const latest = recentQuestions[recentQuestions.length - 1] ?? '';
  if (lookups.length && !patterns.change.test(latest)) return new Set();
  const text = recentQuestions.join('\n');
  return new Set(
    toolGroups
      .filter(
        ({ pattern }) =>
          pattern.test(text) &&
          (hasDocuments || pattern !== patterns.documents),
      )
      .flatMap(({ tools }) => tools),
  );
}

export function keepRequestedDetails(
  name: string,
  args: Record<string, unknown>,
  recentQuestions: string[],
  today: string,
): Record<string, unknown> {
  if (name !== 'create_task' && name !== 'update_task') return args;
  const text = recentQuestions.join('\n');
  const latest = recentQuestions[recentQuestions.length - 1] ?? '';
  const kept = { ...args };
  if (
    findRecurrence(text) === 'none' &&
    !/\b(repeat\w*|recurring|habit|every|each)\b/i.test(text)
  )
    delete kept.repeat;
  if (!/\b(priority|urgent|important|asap|critical)\b/i.test(text))
    delete kept.priority;
  const day = findDay(latest, today);
  if (name === 'create_task' && day) kept.due_date = day;
  return kept;
}
