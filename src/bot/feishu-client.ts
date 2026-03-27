/**
 * Feishu (Lark) API client for sending messages and managing tokens.
 */

interface TenantTokenResponse {
  code: number;
  msg: string;
  tenant_access_token: string;
  expire: number;
}

interface SendMessageResponse {
  code: number;
  msg: string;
  data?: {
    message_id: string;
  };
}

export class FeishuClient {
  private appId: string;
  private appSecret: string;
  private tokenCache: { token: string; expiresAt: number } | null = null;

  constructor(appId: string, appSecret: string) {
    this.appId = appId;
    this.appSecret = appSecret;
  }

  /** Get a valid tenant access token, refreshing if needed. */
  async getTenantAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && this.tokenCache.expiresAt > now + 60_000) {
      return this.tokenCache.token;
    }

    const resp = await fetch(
      'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app_id: this.appId, app_secret: this.appSecret }),
      }
    );

    const data = (await resp.json()) as TenantTokenResponse;
    if (data.code !== 0) {
      throw new Error(`Failed to get tenant token: ${data.msg}`);
    }

    this.tokenCache = {
      token: data.tenant_access_token,
      expiresAt: now + data.expire * 1000,
    };

    return this.tokenCache.token;
  }

  /** Send a text reply to the chat that originated the event. */
  async replyMessage(
    messageId: string,
    text: string
  ): Promise<void> {
    const token = await this.getTenantAccessToken();

    const resp = await fetch(
      `https://open.feishu.cn/open-apis/im/v1/messages/${messageId}/reply`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          msg_type: 'text',
          content: JSON.stringify({ text }),
        }),
      }
    );

    const data = (await resp.json()) as SendMessageResponse;
    if (data.code !== 0) {
      throw new Error(`Failed to reply message: ${data.msg}`);
    }
  }

  /** Send a message to a chat by chat_id. */
  async sendMessage(chatId: string, text: string): Promise<void> {
    const token = await this.getTenantAccessToken();

    const resp = await fetch(
      'https://open.feishu.cn/open-apis/im/v1/messages',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          receive_id: chatId,
          receive_id_type: 'chat_id',
          msg_type: 'text',
          content: JSON.stringify({ text }),
        }),
      }
    );

    const data = (await resp.json()) as SendMessageResponse;
    if (data.code !== 0) {
      throw new Error(`Failed to send message: ${data.msg}`);
    }
  }
}
