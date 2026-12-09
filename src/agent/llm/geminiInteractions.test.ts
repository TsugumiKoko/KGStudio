import { describe, expect, it } from 'vitest';
import type { Message } from '../core/AgentState';
import { consumeGeminiEvents, emptyGeminiSession, parseSseBlock, planGeminiTurn } from './geminiInteractions';

function user(id: string, content: string): Message {
  return { id, role: 'user', content, timestamp: 1 };
}

describe('planGeminiTurn', () => {
  it('sends the first user message without a previous interaction', () => {
    const plan = planGeminiTurn([user('u1', '写一段旋律')], emptyGeminiSession());
    expect(plan.input).toBe('写一段旋律');
    expect(plan.previousInteractionId).toBeUndefined();
    expect(plan.syncedCount).toBe(1);
  });

  it('continues a live chat with the tool result only', () => {
    const messages: Message[] = [
      user('u1', '写一段旋律'),
      {
        id: 'a1',
        role: 'assistant',
        content: null,
        timestamp: 2,
        tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'add_notes', arguments: '{"pitch":60}' } }],
      },
      { id: 't1', role: 'tool', content: '{"success":true}', timestamp: 3, tool_call_id: 'call-1' },
    ];
    const plan = planGeminiTurn(messages, { interactionId: 'interaction-1', syncedCount: 1, anchorId: 'u1' });
    expect(plan.previousInteractionId).toBe('interaction-1');
    expect(plan.input).toEqual([{
      type: 'function_result',
      name: 'add_notes',
      call_id: 'call-1',
      result: [{ type: 'text', text: '{"success":true}' }],
    }]);
  });

  it('flattens restored history when Gemini has no stored interaction', () => {
    const plan = planGeminiTurn([
      user('u1', '你好'),
      { id: 'a1', role: 'assistant', content: '旋律已写好', timestamp: 2 },
    ], emptyGeminiSession());
    expect(plan.previousInteractionId).toBeUndefined();
    expect(plan.input).toEqual([{
      type: 'user_input',
      content: [{ type: 'text', text: '你好\n\n旋律已写好' }],
    }]);
  });
});

describe('Gemini interaction events', () => {
  it('keeps argument deltas that follow the empty arguments object', () => {
    const raw = [
      'event: step.start',
      'data: {"index":3,"step":{"id":"call-9","type":"function_call","name":"add_notes","arguments":{}},"event_type":"step.start"}',
      '',
      'event: step.delta',
      'data: {"index":3,"delta":{"type":"arguments_delta","arguments":"{\\"notes\\":[{\\"pitch\\":60}]}"},"event_type":"step.delta"}',
      '',
      'event: interaction.completed',
      'data: {"event_type":"interaction.completed","interaction":{"id":"interaction-9","status":"requires_action"}}',
      '',
    ].join('\n');

    const parsed = consumeGeminiEvents(parseSseBlock(raw));
    expect(parsed.calls).toEqual([{
      id: 'call-9',
      type: 'function',
      function: { name: 'add_notes', arguments: '{"notes":[{"pitch":60}]}' },
    }]);
  });

  it('collects streamed text and a function call', () => {
    const raw = [
      'event: step.delta',
      'data: {"event_type":"step.delta","index":1,"delta":{"type":"text","text":"好的"}}',
      '',
      'event: step.start',
      'data: {"event_type":"step.start","index":2,"step":{"type":"function_call","id":"call-9","name":"add_notes"}}',
      '',
      'event: step.delta',
      'data: {"event_type":"step.delta","index":2,"delta":{"type":"arguments_delta","arguments":"{\\"pitch\\":60}"}}',
      '',
      'event: interaction.completed',
      'data: {"event_type":"interaction.completed","interaction":{"id":"interaction-9","status":"completed"}}',
      '',
    ].join('\n');

    const parsed = consumeGeminiEvents(parseSseBlock(raw));
    expect(parsed.text).toBe('好的');
    expect(parsed.interactionId).toBe('interaction-9');
    expect(parsed.calls).toEqual([{
      id: 'call-9',
      type: 'function',
      function: { name: 'add_notes', arguments: '{"pitch":60}' },
    }]);
  });
});
