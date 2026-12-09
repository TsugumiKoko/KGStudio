import type { Message } from '../core/AgentState';
import type { OpenAIToolDefinition } from '../tools/BaseTool';
import { getModelTokenLimits } from './modelTokenLimits';
import type { StreamChunk } from './StreamingTypes';
import type { LLMProvider } from './LLMProvider';
import {
  DEFAULT_GEMINI_MODEL,
  consumeGeminiEvents,
  emptyGeminiSession,
  parseSseBlock,
  planGeminiTurn,
  toGeminiTools,
  type GeminiSession,
} from './geminiInteractions';

function errorMessage(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string }; message?: string };
    return parsed.error?.message || parsed.message || body || `Gemini request failed (${status})`;
  } catch {
    return body || `Gemini request failed (${status})`;
  }
}

export class GeminiInteractionsLLMProvider implements LLMProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private session: GeminiSession = emptyGeminiSession();

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey.trim();
    this.model = model.trim() || DEFAULT_GEMINI_MODEL;
  }

  getContextWindow(): number | undefined {
    return getModelTokenLimits(this.model)?.contextWindow;
  }

  getReservedOutputTokens(): number | undefined {
    const limits = getModelTokenLimits(this.model);
    if (!limits) return undefined;
    if (typeof limits.reservedOutputTokens === 'number') return limits.reservedOutputTokens;
    if (typeof limits.maxOutputTokens === 'number') return Math.min(limits.maxOutputTokens, 8_192);
    return undefined;
  }

  estimateHistoryTokens(messages: Message[], systemPrompt?: string, tools?: OpenAIToolDefinition[]): number {
    const payload = JSON.stringify({ model: this.model, messages, systemPrompt, tools: tools ?? [] });
    return Math.ceil(payload.length / 3);
  }

  isContextTooLongError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : '';
    return /context window|maximum context length|input exceeds the context window|context too long|token count/i.test(message);
  }

  async *generateStream(
    messages: Message[],
    systemPrompt?: string,
    tools?: OpenAIToolDefinition[],
  ): AsyncIterableIterator<StreamChunk> {
    const plan = planGeminiTurn(messages, this.session);
    if (Array.isArray(plan.input) && plan.input.length === 0) {
      throw new Error('没有新的对话内容可以发送给 Gemini。');
    }

    const response = await fetch(`${import.meta.env.BASE_URL}api/gemini/interactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { 'x-goog-api-key': this.apiKey } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        input: plan.input,
        ...(systemPrompt ? { system_instruction: systemPrompt } : {}),
        ...(plan.previousInteractionId ? { previous_interaction_id: plan.previousInteractionId } : {}),
        ...(toGeminiTools(tools) ? { tools: toGeminiTools(tools) } : {}),
        stream: true,
      }),
    });

    if (!response.ok) {
      throw new Error(errorMessage(await response.text(), response.status));
    }
    if (!response.body) {
      throw new Error('Gemini 没有返回响应内容。');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const events: unknown[] = [];
    let streamedText = '';

    const takeText = () => {
      const parsed = consumeGeminiEvents(events);
      const next = parsed.text.slice(streamedText.length);
      streamedText = parsed.text;
      return next;
    };

    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const splitAt = buffer.lastIndexOf('\n\n');
      if (splitAt >= 0) {
        events.push(...parseSseBlock(buffer.slice(0, splitAt + 2)));
        buffer = buffer.slice(splitAt + 2);
        const text = takeText();
        if (text) yield { type: 'text', content: text };
      }
      if (done) break;
    }

    if (buffer.trim()) events.push(...parseSseBlock(`${buffer}\n\n`));
    const parsed = consumeGeminiEvents(events);
    const tail = parsed.text.slice(streamedText.length);
    if (tail) yield { type: 'text', content: tail };
    if (parsed.error) throw new Error(parsed.error);

    if (parsed.interactionId) {
      this.session = {
        interactionId: parsed.interactionId,
        syncedCount: plan.syncedCount,
        anchorId: messages[0]?.id ?? null,
      };
    }

    for (const toolCall of parsed.calls) {
      yield { type: 'tool_call', content: '', toolCall };
    }
    yield {
      type: 'done',
      content: '',
      finishReason: parsed.calls.length > 0 ? 'tool_calls' : 'stop',
    };
  }
}
