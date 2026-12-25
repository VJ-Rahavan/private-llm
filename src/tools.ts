import { findPassages } from './store';
import { listDocumentSources, getDocumentPassages } from './store';
import type { Passage } from './rag';
import {
  createTask,
  listTasks,
  updateTask,
  type Priority,
  type Task,
  type TaskStatus,
} from './tasks';
import { listAnnotations } from './annotations';
import { isDay, toDay, type Recurrence } from './dates';
import { extractTasks } from './planner';
import { searchEverything } from './search';
import { saveNote, listNotes, searchNotes } from './notes';

export type ToolDefinition = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, { type: string; description?: string }>;
      required?: string[];
    };
  };
};

export type ToolUse = {
  name: string;
  args: Record<string, unknown>;
  result: string;
};

type ToolResult = {
  content: string;
  passages?: Passage[];
};

export const toolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_documents',
      description:
        'Search the indexed document library for passages relevant to a query. ' +
        'Use when the user asks about their documents or needs reference material.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_current_datetime',
      description:
        'Get the current date, time, day of week, and timezone offset.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate',
      description:
        'Evaluate a mathematical expression. Supports +, -, *, /, %, and parentheses.',
      parameters: {
        type: 'object',
        properties: {
          expression: {
            type: 'string',
            description: 'The expression to evaluate, e.g. "15 * 24 + 7"',
          },
        },
        required: ['expression'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description:
        'Create a task or to-do item for the user. Use when the user asks to remember, track, or do something later.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short task title' },
          details: {
            type: 'string',
            description: 'Additional details or notes',
          },
          priority: { type: 'string', description: 'high, medium, or low' },
          due_date: {
            type: 'string',
            description: 'Due date in YYYY-MM-DD format',
          },
          repeat: {
            type: 'string',
            description:
              'daily, weekly, or monthly for habits and recurring tasks',
          },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_tasks',
      description:
        "List the user's tasks. Can filter by status: pending, in_progress, or done.",
      parameters: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            description: 'Filter by status: pending, in_progress, or done',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_task',
      description:
        'Update, complete, or reschedule a task. Use task ID from list_tasks.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'number', description: 'Task ID' },
          status: {
            type: 'string',
            description: 'New status: pending, in_progress, or done',
          },
          priority: {
            type: 'string',
            description: 'New priority: high, medium, or low',
          },
          title: { type: 'string', description: 'New title' },
          details: { type: 'string', description: 'New details' },
          due_date: {
            type: 'string',
            description: 'New due date in YYYY-MM-DD format',
          },
          repeat: {
            type: 'string',
            description: 'daily, weekly, monthly, or none to stop repeating',
          },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_documents',
      description:
        "List all documents in the user's library. Returns document names and passage counts.",
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_document',
      description:
        'Retrieve all passages from a specific document by name. Use for summarization or full review.',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Document name from list_documents',
          },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'save_note',
      description:
        'Capture a quick note, idea, or thought. Use when the user wants to jot something down or remember a piece of information.',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'The note content' },
          tags: {
            type: 'string',
            description: 'Comma-separated tags for categorization',
          },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_notes',
      description: "List the user's recent notes and captured thoughts.",
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Optional search query to filter notes',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_everything',
      description:
        "Search the user's notes, tasks, documents, and earlier chats by keyword.",
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Keywords to look for' },
        },
        required: ['query'],
      },
    },
  },
];

const recurrences: unknown[] = ['none', 'daily', 'weekly', 'monthly'];

function repeatFrom(value: unknown): Recurrence | undefined {
  return recurrences.includes(value) ? (value as Recurrence) : undefined;
}

function invalidDay(value: unknown): boolean {
  return !!value && !isDay(String(value));
}

function describeTask(task: Task): string {
  return (
    `"${task.title}" [${task.status}] [${task.priority}]` +
    (task.dueDate ? ` due ${task.dueDate}` : '') +
    (task.recurrence === 'none' ? '' : ` repeats ${task.recurrence}`)
  );
}

function evaluate(expr: string): number {
  let pos = 0;
  const ch = () => expr[pos];
  const advance = () => expr[pos++];
  const skipWs = () => {
    while (pos < expr.length && expr[pos] === ' ') pos++;
  };

  const parseNumber = (): number => {
    skipWs();
    let n = '';
    if (ch() === '-') n += advance();
    while (
      pos < expr.length &&
      ((ch()! >= '0' && ch()! <= '9') || ch() === '.')
    )
      n += advance();
    if (!n || n === '-') throw new Error('expected number');
    return parseFloat(n);
  };

  const parseFactor = (): number => {
    skipWs();
    if (ch() === '(') {
      advance();
      const v = parseExpr();
      skipWs();
      if (ch() !== ')') throw new Error('expected )');
      advance();
      return v;
    }
    return parseNumber();
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    skipWs();
    while (
      pos < expr.length &&
      (ch() === '*' || ch() === '/' || ch() === '%')
    ) {
      const op = advance();
      const right = parseFactor();
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
      skipWs();
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    skipWs();
    while (pos < expr.length && (ch() === '+' || ch() === '-')) {
      const op = advance();
      const right = parseTerm();
      if (op === '+') left += right;
      else left -= right;
      skipWs();
    }
    return left;
  };

  const result = parseExpr();
  skipWs();
  if (pos < expr.length) throw new Error('unexpected: ' + ch());
  return result;
}

const executors: Record<
  string,
  (args: Record<string, unknown>) => Promise<ToolResult>
> = {
  async search_documents(args) {
    const query = String(args.query || '');
    if (!query) return { content: 'Error: query is required.' };
    const passages = await findPassages(query);
    if (!passages.length) return { content: 'No relevant passages found.' };
    const content = passages
      .map((p, i) => `[${i + 1}] ${p.source}\n${p.text}`)
      .join('\n\n');
    return { content, passages };
  },

  async get_current_datetime() {
    const now = new Date();
    const offset = -now.getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const h = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
    const m = String(Math.abs(offset) % 60).padStart(2, '0');
    return {
      content:
        `${now.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })}, ` + `${now.toLocaleTimeString()}. UTC${sign}${h}:${m}.`,
    };
  },

  async calculate(args) {
    const expression = String(args.expression || '');
    if (!expression) return { content: 'Error: expression is required.' };
    try {
      const result = evaluate(expression);
      if (!isFinite(result)) return { content: 'Error: result is not finite.' };
      return { content: `${expression} = ${result}` };
    } catch (e) {
      return {
        content: `Error: ${
          e instanceof Error ? e.message : 'invalid expression'
        }.`,
      };
    }
  },

  async create_task(args) {
    const title = String(args.title || '').trim();
    if (!title) return { content: 'Error: title is required.' };
    const priority = (
      ['high', 'medium', 'low'].includes(String(args.priority))
        ? String(args.priority)
        : 'medium'
    ) as Priority;
    if (invalidDay(args.due_date))
      return {
        content: 'Error: due_date must be a real date in YYYY-MM-DD format.',
      };
    const dueDate = args.due_date ? String(args.due_date) : undefined;
    const task = await createTask({
      title,
      details: args.details ? String(args.details) : undefined,
      priority,
      dueDate,
      recurrence: repeatFrom(args.repeat),
    });
    return { content: `Task #${task.id} created: ${describeTask(task)}` };
  },

  async list_tasks(args) {
    const validStatuses = ['pending', 'in_progress', 'done'];
    const status = validStatuses.includes(String(args.status))
      ? (String(args.status) as TaskStatus)
      : undefined;
    const tasks = await listTasks(status);
    if (!tasks.length)
      return { content: status ? `No ${status} tasks.` : 'No tasks yet.' };
    const lines = tasks.map(t => {
      return `#${t.id} ${describeTask(t)}`;
    });
    return { content: lines.join('\n') };
  },

  async update_task(args) {
    const id = Number(args.id);
    if (!id) return { content: 'Error: valid task id is required.' };
    if (invalidDay(args.due_date))
      return {
        content: 'Error: due_date must be a real date in YYYY-MM-DD format.',
      };
    const fields: Parameters<typeof updateTask>[1] = {};
    if (
      args.status &&
      ['pending', 'in_progress', 'done'].includes(String(args.status))
    )
      fields.status = String(args.status) as TaskStatus;
    if (
      args.priority &&
      ['high', 'medium', 'low'].includes(String(args.priority))
    )
      fields.priority = String(args.priority) as Priority;
    if (args.title) fields.title = String(args.title);
    if (args.details) fields.details = String(args.details);
    if (args.due_date) fields.dueDate = String(args.due_date);
    const recurrence = repeatFrom(args.repeat);
    if (recurrence) fields.recurrence = recurrence;
    if (!Object.keys(fields).length)
      return { content: 'Error: no valid changes were given.' };
    const updated = await updateTask(id, fields);
    return {
      content: updated
        ? `Task #${id} updated: ${describeTask(updated)}`
        : `Task #${id} not found.`,
    };
  },

  async list_documents() {
    const docs = await listDocumentSources();
    if (!docs.length) return { content: 'No documents in the library.' };
    const lines = docs.map(d => `${d.name} (${d.count} passages)`);
    return { content: lines.join('\n') };
  },

  async get_document(args) {
    const name = String(args.name || '').trim();
    if (!name) return { content: 'Error: document name is required.' };
    const passages = await getDocumentPassages(name);
    if (!passages.length)
      return { content: `No passages found for "${name}".` };
    const annotations = await listAnnotations(name);
    const content = passages
      .map((p, i) => {
        const comment = annotations.get(p.source)?.comment;
        return (
          `[${i + 1}] ${p.source}\n${p.text}` +
          (comment ? `\nUser comment: ${comment}` : '')
        );
      })
      .join('\n\n');
    return { content, passages };
  },

  async save_note(args) {
    const content = String(args.content || '').trim();
    if (!content) return { content: 'Error: note content is required.' };
    const tags = args.tags
      ? String(args.tags)
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
      : [];
    const note = await saveNote({ content, tags });
    const actions = extractTasks(content, toDay(new Date()));
    return {
      content:
        `Note #${note.id} saved.` +
        (tags.length ? ` Tags: ${tags.join(', ')}.` : '') +
        (actions.length
          ? ` Possible tasks to offer the user: ${actions
              .map(a => a.title)
              .join('; ')}.`
          : ''),
    };
  },

  async list_notes(args) {
    const query = args.query ? String(args.query).trim() : '';
    const notes = query ? await searchNotes(query) : await listNotes();
    if (!notes.length)
      return { content: query ? 'No matching notes.' : 'No notes yet.' };
    const lines = notes.map(n => {
      const date = new Date(n.createdAt).toLocaleDateString();
      const tags = n.tags.length ? ` [${n.tags.join(', ')}]` : '';
      return `#${n.id} (${date})${tags}: ${n.content.slice(0, 100)}`;
    });
    return { content: lines.join('\n') };
  },

  async search_everything(args) {
    const query = String(args.query || '');
    const hits = await searchEverything(query, { answersOnly: true });
    if (!hits.length) return { content: 'Nothing found.' };
    return {
      content: hits
        .slice(0, 8)
        .map(hit => `[${hit.kind}] ${hit.title}: ${hit.snippet}`)
        .join('\n'),
    };
  },
};

export async function executeTool(
  name: string,
  rawArgs: string,
): Promise<ToolResult> {
  const executor = executors[name];
  if (!executor) return { content: `Error: unknown tool "${name}".` };
  try {
    const args = rawArgs ? JSON.parse(rawArgs) : {};
    return await executor(args);
  } catch {
    return { content: 'Error: could not parse tool arguments.' };
  }
}
