import type { TokenData } from 'llama.rn';
import { openModel } from './local';
import { toDay } from './dates';
import { keepRequestedDetails, planLookups, relevantTools } from './routing';
import { listDocumentSources } from './store';
import { listTasks } from './tasks';
import { agendaFor, planDay } from './planner';
import {
  toolDefinitions,
  executeTool,
  type ToolDefinition,
  type ToolUse,
} from './tools';

const MAX_ROUNDS = 3;
const MAX_TOKENS = 1024;
const TEMPERATURE = 0.3;
const RECENT_QUESTIONS = 2;
const MAX_TOOL_RESULT = 5000;

export type { ToolUse };

export type AgentResult = {
  text: string;
  toolUses: ToolUse[];
  sources: { source: string; text: string }[];
};

export type AgentCallbacks = {
  onText: (textSoFar: string) => void;
  onStatus: (label: string) => void;
};

type ModelCall = {
  id?: string | null;
  function: { name: string; arguments?: unknown };
};

function normalizeCalls(calls: ModelCall[], round: number) {
  return calls.map((call, i) => ({
    type: 'function',
    id: call.id || `call-${round + 1}-${i + 1}`,
    function: {
      name: call.function.name,
      arguments:
        typeof call.function.arguments === 'string'
          ? call.function.arguments
          : JSON.stringify(call.function.arguments ?? {}),
    },
  }));
}

function shorten(text: string): string {
  return text.length > MAX_TOOL_RESULT
    ? `${text.slice(0, MAX_TOOL_RESULT)}\n[The rest was left out to fit.]`
    : text;
}

function streamAnswer(callbacks: AgentCallbacks) {
  let shown = '';
  return {
    receive({ content }: TokenData) {
      const text = content?.trimStart();
      if (!text || text === shown) return;
      if (!shown) callbacks.onStatus('Answering');
      shown = text;
      callbacks.onText(text);
    },
    discard() {
      if (shown) callbacks.onText('');
      shown = '';
    },
  };
}

const toolGuidance: Record<string, string> = {
  search_documents:
    'Use search_documents when the user asks about their documents. ',
  create_task:
    'Use create_task when the user wants to be reminded of, plan, or track something. ',
  save_note: 'Use save_note when the user wants to keep a thought or idea. ',
};

export async function runAgent(
  history: { role: string; content: string }[],
  callbacks: AgentCallbacks,
): Promise<AgentResult> {
  const [documents, tasks] = await Promise.all([
    listDocumentSources(),
    listTasks(),
  ]);
  const now = new Date();
  const questions = history
    .filter(message => message.role === 'user')
    .slice(-RECENT_QUESTIONS)
    .map(message => message.content);
  const lookups = planLookups(
    questions[questions.length - 1] ?? '',
    documents.map(document => document.name),
  );
  const offered = relevantTools(questions, lookups, documents.length > 0);
  const tools: ToolDefinition[] = toolDefinitions.filter(tool =>
    offered.has(tool.function.name),
  );

  const usesDocuments =
    offered.has('search_documents') ||
    lookups.some(({ name }) => /_documents?$/.test(name));

  const system =
    "You are a helpful assistant running locally on the user's device. " +
    Object.entries(toolGuidance)
      .filter(([name]) => offered.has(name))
      .map(([, guidance]) => guidance)
      .join('') +
    (lookups.length
      ? "The user's saved information has already been looked up for you. Answer from those results, and say so if they do not contain the answer. "
      : '') +
    (usesDocuments ? 'Cite retrieved passages using [1], [2], etc. ' : '') +
    agendaFor(planDay(tasks, [], now), now);

  const exchange: Record<string, unknown>[] = [];
  const toolUses: ToolUse[] = [];
  const sources: { source: string; text: string }[] = [];

  async function callTool(name: string, rawArgs: string, id: string) {
    callbacks.onStatus(`Using ${name.replace(/_/g, ' ')}`);
    let args: Record<string, unknown> = {};
    let checkedArgs = rawArgs;
    try {
      args = keepRequestedDetails(
        name,
        JSON.parse(rawArgs),
        questions,
        toDay(now),
      );
      checkedArgs = JSON.stringify(args);
    } catch {}
    const result = await executeTool(name, checkedArgs);
    toolUses.push({ name, args, result: result.content });
    sources.push(
      ...(result.passages ?? []).map(({ source, text }) => ({ source, text })),
    );
    exchange.push({
      role: 'tool',
      content: shorten(result.content),
      tool_call_id: id,
    });
  }

  for (const [i, { name, args }] of lookups.entries()) {
    const id = `lookup-${i + 1}`;
    const rawArgs = JSON.stringify(args);
    exchange.push({
      role: 'assistant',
      content: '',
      tool_calls: [
        { type: 'function', id, function: { name, arguments: rawArgs } },
      ],
    });
    await callTool(name, rawArgs, id);
  }

  const context = await openModel('chat');
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const isLast = round === MAX_ROUNDS - 1;
      const withTools = !isLast && tools.length > 0;

      const messages: Record<string, unknown>[] = [
        { role: 'system', content: system },
        ...history,
        ...exchange,
      ];
      const answer = streamAnswer(callbacks);

      if (withTools) {
        callbacks.onStatus(round === 0 ? 'Thinking' : 'Reasoning');

        const result = await (context as any).completion(
          {
            messages,
            n_predict: MAX_TOKENS,
            temperature: TEMPERATURE,
            tools,
            tool_choice: 'auto',
          },
          answer.receive,
        );

        if (!result.tool_calls?.length) {
          return {
            text: (result.content || result.text || '').trim(),
            toolUses,
            sources,
          };
        }

        answer.discard();
        const calls = normalizeCalls(result.tool_calls, round);
        exchange.push({
          role: 'assistant',
          content: result.content || '',
          tool_calls: calls,
        });

        for (const call of calls)
          await callTool(call.function.name, call.function.arguments, call.id);
      } else {
        callbacks.onStatus('Generating answer');

        const result = await (context as any).completion(
          {
            messages,
            n_predict: MAX_TOKENS,
            temperature: TEMPERATURE,
          },
          answer.receive,
        );

        return {
          text: (result.content || result.text || '').trim(),
          toolUses,
          sources,
        };
      }
    }

    return { text: '', toolUses, sources };
  } finally {
    await context.release();
  }
}
