// Messages to one Telegram chat, through a bot of your own. The bot's token never leaves this file, not even in an error.
export type Ask = (url: string, init?: RequestInit) => Promise<Response>;
export class TelegramError extends Error { constructor(message: string, readonly wait = 0, readonly gone = false) { super(message); } }

export function telegram(token: string, ask: Ask = fetch) {
  async function call(method: string, body: object = {}): Promise<any> {
    let r: Response, answer: any;
    try { r = await ask(`https://api.telegram.org/bot${token}/${method}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000)}); answer = await r.json(); }
    catch { throw new TelegramError('Telegram could not be reached'); }
    if (answer?.ok) return answer.result;
    if (r.status === 401 || r.status === 404) throw new TelegramError('Telegram does not accept the bot token');
    if (r.status === 403) throw new TelegramError('The bot was blocked or removed in Telegram', 0, true);
    throw new TelegramError(`Telegram answered ${r.status}`, answer?.parameters?.retry_after ?? 0);
  }
  return {
    name: async (): Promise<string> => (await call('getMe')).username,
    send: (chat: string, text: string) => call('sendMessage', {chat_id: chat, text, link_preview_options: {is_disabled: true}}),
    /** The private chat in which someone pressed Start with this code, if it happened yet */
    async started(code: string): Promise<{chat: string; who: string} | null> {
      for (const u of await call('getUpdates', {allowed_updates: ['message']})) {
        const m = u.message;
        if (m?.text === `/start ${code}` && m.chat.type === 'private') { await call('getUpdates', {offset: u.update_id + 1, limit: 1}).catch(() => {}); return {chat: String(m.chat.id), who: m.from?.first_name ?? ''}; }
      }
      return null;
    },
  };
}
