import { openModel } from './local';
import { libraryCount } from './store';
import {
  toolDefinitions,
  executeTool,
  type ToolDefinition,
  type ToolUse,
} from './tools';

const MAX_ROUNDS = 3;
const MAX_TOKENS = 1024;

export type { ToolUse };

export type AgentResult = {
  text: string;
  toolUses: ToolUse[];
  sources: { source: string; text: string }[];
};

export type AgentCallbacks = {
  onToken: (text: string) => void;
  onStatus: (label: string) => void;
};

export async function runAgent(
  history: { role: string; content: string }[],
  callbacks: AgentCallbacks,
): Promise<AgentResult> {
  const docCount = await libraryCount();
  const tools: ToolDefinition[] =
    docCount > 0
      ? toolDefinitions
      : toolDefinitions.filter(t => t.function.name !== 'search_documents');

  const system =
    'You are a helpful assistant running locally on the user\'s device. ' +
    'Use the provided tools when they would help answer the question. ' +
    (docCount > 0
      ? 'Always use search_documents when the user asks about their documents. '
      : '') +
    'Cite retrieved passages using [1], [2], etc. ' +
    'If the tools do not help, answer from your own knowledge.';

  const exchange: Record<string, unknown>[] = [];
  const toolUses: ToolUse[] = [];
  const sources: { source: string; text: string }[] = [];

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

      if (withTools) {
        callbacks.onStatus(round === 0 ? 'Thinking' : 'Reasoning');

        const result = await (context as any).completion({
          messages,
          n_predict: MAX_TOKENS,
          temperature: 0.7,
          tools,
          tool_choice: 'auto',
        });

        if (!result.tool_calls?.length) {
          return {
            text: (result.content || result.text || '').trim(),
            toolUses,
            sources,
          };
        }

        exchange.push({
          role: 'assistant',
          content: result.content || '',
          tool_calls: result.tool_calls,
        });

        for (const call of result.tool_calls) {
          const name: string = call.function.name;
          const rawArgs: string = call.function.arguments ?? '{}';

          callbacks.onStatus(`Using ${name.replace(/_/g, ' ')}`);

          const toolResult = await executeTool(name, rawArgs);

          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(rawArgs);
          } catch {}

          toolUses.push({ name, args: parsed, result: toolResult.content });

          if (toolResult.passages) {
            sources.push(
              ...toolResult.passages.map(p => ({
                source: p.source,
                text: p.text,
              })),
            );
          }

          exchange.push({
            role: 'tool',
            content: toolResult.content,
            tool_call_id: call.id,
          });
        }
      } else {
        callbacks.onStatus('Generating answer');

        const result = await (context as any).completion(
          {
            messages,
            n_predict: MAX_TOKENS,
            temperature: 0.7,
          },
          (token: { token: string }) => callbacks.onToken(token.token),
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
