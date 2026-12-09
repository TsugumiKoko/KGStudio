import type { Message, ToolCall } from '../core/AgentState';
import type { OpenAIToolDefinition } from '../tools/BaseTool';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export interface GeminiSession {
  interactionId: string | null;
  syncedCount: number;
  anchorId: string | null;
}

export interface GeminiTurnPlan {
  input: string | Array<Record<string, unknown>>;
  previousInteractionId?: string;
  syncedCount: number;
}

export function emptyGeminiSession(): GeminiSession {
  return { interactionId: null, syncedCount: 0, anchorId: null };
}

export function toGeminiTools(tools: OpenAIToolDefinition[] | undefined): Array<Record<string, unknown>> | undefined {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((tool) => ({
    type: 'function',
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
  }));
}

function toolName(messages: Message[], toolCallId: string | undefined): string | undefined {
  if (!toolCallId) return undefined;
  for (const message of messages) {
    const match = message.tool_calls?.find((call) => call.id === toolCallId);
    if (match) return match.function.name;
  }
  return undefined;
}

function transcript(messages: Message[]): string {
  return messages.map((message) => {
    if (message.role === 'assistant') {
      const calls = (message.tool_calls ?? [])
        .map((call) => `${call.function.name}(${call.function.arguments})`)
        .join('\n');
      return [message.content, calls].filter(Boolean).join('\n');
    }
    return message.content ?? '';
  }).filter(Boolean).join('\n\n');
}

function userInput(text: string): Record<string, unknown> {
  return { type: 'user_input', content: [{ type: 'text', text }] };
}

/**
 * Plan one Interactions API turn.
 * Live chats continue with previous_interaction_id. Restored history, which has
 * no stored interaction, is sent once as text because thought signatures are gone.
 */
export function planGeminiTurn(messages: Message[], session: GeminiSession): GeminiTurnPlan {
  const anchorId = messages[0]?.id ?? null;
  const reset = session.anchorId !== anchorId || messages.length < session.syncedCount;
  const active = reset ? emptyGeminiSession() : session;

  if (!active.interactionId) {
    const onlyUsers = messages.every((message) => message.role === 'user');
    if (onlyUsers && messages.length === 1) {
      return { input: messages[0]?.content ?? '', syncedCount: messages.length };
    }
    if (onlyUsers) {
      return {
        input: messages.map((message) => userInput(message.content ?? '')),
        syncedCount: messages.length,
      };
    }
    return { input: [userInput(transcript(messages))], syncedCount: messages.length };
  }

  const steps: Array<Record<string, unknown>> = [];
  for (const message of messages.slice(active.syncedCount)) {
    if (message.role === 'tool') {
      steps.push({
        type: 'function_result',
        name: toolName(messages, message.tool_call_id),
        call_id: message.tool_call_id,
        result: [{ type: 'text', text: message.content ?? '' }],
      });
    } else if (message.role === 'user') {
      steps.push(userInput(message.content ?? ''));
    }
  }

  return {
    input: steps,
    previousInteractionId: active.interactionId,
    syncedCount: messages.length,
  };
}

interface PendingCall {
  id: string;
  name: string;
  arguments: string;
  complete: boolean;
}

export interface ParsedGeminiEvent {
  text: string;
  calls: ToolCall[];
  interactionId?: string;
  error?: string;
}

function argumentsToString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return JSON.stringify(value);
  return '';
}

function isEmptyArguments(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' || trimmed === '{}';
  }
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

export function consumeGeminiEvents(events: unknown[]): ParsedGeminiEvent {
  const pending = new Map<number, PendingCall>();
  let text = '';
  let interactionId: string | undefined;
  let completedCalls: ToolCall[] | null = null;
  let error: string | undefined;

  for (const event of events) {
    const record = asRecord(event);
    if (!record) continue;
    const eventType = record.event_type;

    if (eventType === 'error') {
      const details = asRecord(record.error);
      error = typeof details?.message === 'string' ? details.message : 'Gemini request failed';
    }

    if (eventType === 'interaction.created' || eventType === 'interaction.completed') {
      const interaction = asRecord(record.interaction);
      if (typeof interaction?.id === 'string') interactionId = interaction.id;
      if (eventType === 'interaction.completed' && Array.isArray(interaction?.steps)) {
        const calls = interaction.steps.flatMap((step): ToolCall[] => {
          const item = asRecord(step);
          if (!item || item.type !== 'function_call' || typeof item.name !== 'string') return [];
          return [{
            id: typeof item.id === 'string' ? item.id : '',
            type: 'function',
            function: { name: item.name, arguments: argumentsToString(item.arguments) },
          }];
        });
        if (calls.length > 0) completedCalls = calls;
      }
    }

    if (eventType === 'step.start') {
      const step = asRecord(record.step);
      const index = typeof record.index === 'number' ? record.index : pending.size;
      if (step?.type === 'function_call') {
        // Streaming sends arguments:{} on start, then the JSON in arguments_delta.
        const empty = isEmptyArguments(step.arguments);
        pending.set(index, {
          id: typeof step.id === 'string' ? step.id : '',
          name: typeof step.name === 'string' ? step.name : '',
          arguments: empty ? '' : argumentsToString(step.arguments),
          complete: !empty,
        });
      }
    }

    if (eventType === 'step.delta') {
      const delta = asRecord(record.delta);
      const index = typeof record.index === 'number' ? record.index : 0;
      if (delta?.type === 'text' && typeof delta.text === 'string') text += delta.text;
      if (delta?.type === 'arguments_delta' && typeof delta.arguments === 'string') {
        const current = pending.get(index) ?? { id: '', name: '', arguments: '', complete: false };
        if (!current.complete) {
          current.arguments += delta.arguments;
          pending.set(index, current);
        }
      }
    }
  }

  const streamedCalls = [...pending.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, call]) => ({
      id: call.id,
      type: 'function' as const,
      function: { name: call.name, arguments: call.arguments },
    }))
    .filter((call) => call.function.name);

  const calls = (completedCalls ?? streamedCalls).map((call) => {
    if (!isEmptyArguments(call.function.arguments)) return call;
    const streamed = streamedCalls.find((item) => item.id === call.id && item.function.name === call.function.name);
    return streamed && !isEmptyArguments(streamed.function.arguments) ? streamed : call;
  });

  return { text, calls, interactionId, error };
}

export function parseSseBlock(block: string): unknown[] {
  const events: unknown[] = [];
  for (const part of block.split('\n\n')) {
    const data = part
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    if (!data || data === '[DONE]') continue;
    try {
      events.push(JSON.parse(data));
    } catch {
      // Incomplete or non-JSON keepalive frames are ignored.
    }
  }
  return events;
}
