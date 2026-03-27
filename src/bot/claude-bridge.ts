/**
 * Claude Bridge: calls the Anthropic API with a conversation history.
 * Each chat_id maintains its own history for multi-turn context.
 */

import Anthropic from '@anthropic-ai/sdk';

// Keep a per-chat message history (up to MAX_HISTORY turns)
const MAX_HISTORY = 20;

const histories = new Map<string, Anthropic.MessageParam[]>();

export class ClaudeBridge {
  private client: Anthropic;
  private systemPrompt: string;

  constructor(apiKey: string, systemPrompt?: string) {
    this.client = new Anthropic({ apiKey });
    this.systemPrompt =
      systemPrompt ||
      'You are a helpful AI assistant embedded in a Feishu group chat. ' +
      'Respond concisely and helpfully in the same language the user wrote in.';
  }

  async chat(chatId: string, userText: string): Promise<string> {
    const history = histories.get(chatId) ?? [];

    history.push({ role: 'user', content: userText });

    // Trim history to stay within limits
    while (history.length > MAX_HISTORY * 2) {
      history.splice(0, 2);
    }

    const stream = this.client.messages.stream({
      model: 'claude-opus-4-6',
      max_tokens: 4096,
      thinking: { type: 'adaptive' },
      system: this.systemPrompt,
      messages: history,
    });

    const response = await stream.finalMessage();

    const assistantText = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');

    history.push({ role: 'assistant', content: response.content });
    histories.set(chatId, history);

    return assistantText;
  }

  /** Clear the history for a specific chat. */
  clearHistory(chatId: string): void {
    histories.delete(chatId);
  }
}
