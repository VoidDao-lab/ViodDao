/**
 * Feishu bot webhook server.
 *
 * Environment variables required:
 *   FEISHU_APP_ID          - Your Feishu app ID
 *   FEISHU_APP_SECRET      - Your Feishu app secret
 *   FEISHU_VERIFY_TOKEN    - Verification token from Feishu Open Platform
 *   FEISHU_ENCRYPT_KEY     - (optional) Encrypt key if message encryption is enabled
 *   ANTHROPIC_API_KEY      - Anthropic API key (or set via `claude auth login`)
 *   BOT_SYSTEM_PROMPT      - (optional) Custom system prompt for the bot
 *   PORT                   - (optional) HTTP port, default 3000
 */

import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import { FeishuClient } from './feishu-client.js';
import { ClaudeBridge } from './claude-bridge.js';
import { getApiKey } from '../config.js';

// --- Feishu event payload types ---

interface FeishuEventHeader {
  event_id: string;
  event_type: string;
  create_time: string;
  token: string;
  app_id: string;
  tenant_key: string;
}

interface FeishuMessageSender {
  sender_id: { user_id: string; union_id: string; open_id: string };
  sender_type: string;
}

interface FeishuMessageBody {
  content: string; // JSON string: {"text":"..."}
}

interface FeishuMessage {
  message_id: string;
  root_id?: string;
  parent_id?: string;
  msg_type: string;
  create_time: string;
  chat_id: string;
  chat_type: string; // "group" | "p2p"
  mentions?: Array<{ id: { open_id: string }; name: string; key: string }>;
  body: FeishuMessageBody;
}

interface FeishuMessageEvent {
  sender: FeishuMessageSender;
  message: FeishuMessage;
}

interface FeishuWebhookPayload {
  schema?: string;
  // Challenge verification
  challenge?: string;
  token?: string;
  type?: string;
  // Event envelope
  header?: FeishuEventHeader;
  event?: FeishuMessageEvent;
  // Encrypted payload
  encrypt?: string;
}

// --- Decryption helper ---

function decryptPayload(encrypted: string, key: string): FeishuWebhookPayload {
  const keyHash = crypto.createHash('sha256').update(key).digest();
  const encryptedBuf = Buffer.from(encrypted, 'base64');
  const iv = encryptedBuf.slice(0, 16);
  const data = encryptedBuf.slice(16);
  const decipher = crypto.createDecipheriv('aes-256-cbc', keyHash, iv);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf-8')) as FeishuWebhookPayload;
}

// --- Server factory ---

export function createBotServer(): express.Express {
  const appId = process.env.FEISHU_APP_ID ?? '';
  const appSecret = process.env.FEISHU_APP_SECRET ?? '';
  const verifyToken = process.env.FEISHU_VERIFY_TOKEN ?? '';
  const encryptKey = process.env.FEISHU_ENCRYPT_KEY ?? '';

  const apiKey = process.env.ANTHROPIC_API_KEY ?? getApiKey();
  if (!apiKey) {
    throw new Error(
      'No Anthropic API key found. Run `claude auth login` or set ANTHROPIC_API_KEY.'
    );
  }

  const feishu = new FeishuClient(appId, appSecret);
  const bridge = new ClaudeBridge(apiKey, process.env.BOT_SYSTEM_PROMPT);

  // Deduplicate processed event IDs (prevents double-processing on Feishu retries)
  const processedEvents = new Set<string>();

  const app = express();
  app.use(express.json());

  app.post('/webhook/event', async (req: Request, res: Response) => {
    let payload: FeishuWebhookPayload = req.body as FeishuWebhookPayload;

    // Decrypt if encryption is enabled
    if (payload.encrypt && encryptKey) {
      try {
        payload = decryptPayload(payload.encrypt, encryptKey);
      } catch (err) {
        console.error('[bot] Failed to decrypt payload:', err);
        res.status(400).json({ error: 'decryption_failed' });
        return;
      }
    }

    // 1. Challenge verification (Feishu sends this when you first configure the webhook)
    if (payload.type === 'url_verification' || payload.challenge) {
      // Optionally verify token
      if (verifyToken && payload.token !== verifyToken) {
        res.status(401).json({ error: 'invalid_token' });
        return;
      }
      res.json({ challenge: payload.challenge });
      return;
    }

    // 2. Verify event token
    if (verifyToken && payload.header?.token !== verifyToken) {
      res.status(401).json({ error: 'invalid_token' });
      return;
    }

    // Ack immediately — Feishu expects a 200 within 3 seconds
    res.json({ code: 0 });

    // 3. Handle im.message.receive_v1
    if (payload.header?.event_type !== 'im.message.receive_v1') return;

    const event = payload.event;
    if (!event) return;

    const { message } = event;

    // Skip bot's own messages
    if (event.sender.sender_type === 'app') return;

    // Deduplicate
    const eventId = payload.header.event_id;
    if (processedEvents.has(eventId)) return;
    processedEvents.add(eventId);
    // Keep set from growing unboundedly
    if (processedEvents.size > 1000) {
      const [first] = processedEvents;
      processedEvents.delete(first);
    }

    // Only handle text messages
    if (message.msg_type !== 'text') return;

    let text: string;
    try {
      const body = JSON.parse(message.body.content) as { text: string };
      text = body.text ?? '';
    } catch {
      return;
    }

    // In group chats, only respond when @mentioned
    const botOpenId = process.env.FEISHU_BOT_OPEN_ID;
    if (message.chat_type === 'group') {
      const mentioned = message.mentions?.some(
        (m) => !botOpenId || m.id.open_id === botOpenId
      );
      if (!mentioned) return;

      // Strip @mention tags from text: <at user_id="...">Name</at>
      text = text.replace(/<at[^>]*>[^<]*<\/at>/g, '').trim();
    }

    if (!text) return;

    console.log(`[bot] [${message.chat_id}] User: ${text}`);

    try {
      const reply = await bridge.chat(message.chat_id, text);
      console.log(`[bot] [${message.chat_id}] Claude: ${reply.slice(0, 120)}...`);
      await feishu.replyMessage(message.message_id, reply);
    } catch (err) {
      console.error('[bot] Error generating reply:', err);
      await feishu.replyMessage(
        message.message_id,
        '抱歉，处理您的请求时出错了，请稍后重试。'
      ).catch(() => undefined);
    }
  });

  // Health check
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  return app;
}

export function startBotServer(port = 3000): void {
  const app = createBotServer();
  app.listen(port, () => {
    console.log(`[bot] Feishu × Claude bridge running on port ${port}`);
    console.log(`[bot] Webhook URL: http://<your-server>:${port}/webhook/event`);
  });
}
