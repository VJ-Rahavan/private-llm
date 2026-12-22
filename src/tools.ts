import { findPassages } from './store';
import type { Passage } from './rag';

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
      description: 'Get the current date, time, day of week, and timezone offset.',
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
];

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
        `${now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}, ` +
        `${now.toLocaleTimeString()}. UTC${sign}${h}:${m}.`,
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
        content: `Error: ${e instanceof Error ? e.message : 'invalid expression'}.`,
      };
    }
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
