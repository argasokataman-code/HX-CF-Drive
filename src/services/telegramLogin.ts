/**
 * Telegram QR login: the browser shows https://t.me/<bot>?start=login_<nonce>.
 * Telegram delivers the /start update to our webhook; after checking the webhook
 * secret and that the Telegram user is allowed, the browser polls once and gets
 * a regular admin API token. No MTProto session or account password is stored.
 */
import type { Env } from '../env';
import { allBots, type BotRow, tgCall } from '../drivers/tg';
import { forgetToken } from '../lib/auth';
import { rtHmac, rtRandom } from '../lib/rt';
import { sealApiToken } from '../lib/tokenSeal';
import { HttpError, newId, now, safeEqual, sha256Hex } from '../lib/util';

export const LOGIN_TTL_MS = 5 * 60_000;
const START_MIN = 20;
const starts = new Map<string, number[]>();
const webhookReady = new Map<string, number>();

interface LoginRow {
  id: string;
  status: 'pending' | 'approved' | 'consumed';
  user_id: string | null;
  username: string | null;
  expires_at: number;
}

export interface LoginChallenge {
  pollId: string;
  url: string;
  botUsername: string;
  expiresAt: number;
}

export type LoginPoll =
  | { status: 'pending' | 'expired' | 'consumed' }
  | { status: 'approved'; token: string; user: { id: string; username: string | null } };

export interface TelegramUpdate {
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
    from?: { id?: number; username?: string };
  };
}

/** Per-IP throttle for unauthenticated QR starts. Keeps D1 rows and Telegram calls bounded. */
export function allowLoginStart(ip: string): boolean {
  const t = now();
  const key = ip || 'unknown';
  const list = (starts.get(key) ?? []).filter((x) => t - x < 60_000);
  if (list.length >= START_MIN) {
    starts.set(key, list);
    return false;
  }
  if (starts.size > 5000) starts.clear();
  list.push(t);
  starts.set(key, list);
  return true;
}

export function clearTelegramLoginCaches(): void {
  starts.clear();
  webhookReady.clear();
}

/** Choose the Bot used for QR login (TG_LOGIN_BOT by id or @username, otherwise first active Bot). */
export async function loginBot(env: Env): Promise<BotRow | null> {
  const bots = (await allBots(env)).filter((b) => b.status === 'active' && b.username && b.token);
  const want = env.TG_LOGIN_BOT?.trim().replace(/^@/, '').toLowerCase();
  if (want) return bots.find((b) => b.id === want || b.username!.toLowerCase() === want) ?? null;
  return bots[0] ?? null;
}

/** Webhook secret token derived from SIGNING_KEY; deterministic so redeploys do not invalidate it. */
export async function webhookSecret(env: Pick<Env, 'SIGNING_KEY'>, botId: string): Promise<string> {
  const sig = await rtHmac(env.SIGNING_KEY ?? '', new TextEncoder().encode(`tg-login-webhook:${botId}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes: number): string {
  const s = btoa(String.fromCharCode(...rtRandom(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return s;
}

async function ensureWebhook(env: Env, bot: BotRow, origin: string): Promise<void> {
  const url = `${origin.replace(/\/+$/, '')}/tg/webhook/${bot.id}`;
  const key = `${bot.id}|${url}`;
  const hit = webhookReady.get(key);
  if (hit && now() - hit < 10 * 60_000) return;
  try {
    await tgCall(bot.token, 'setWebhook', {
      url,
      secret_token: await webhookSecret(env, bot.id),
      allowed_updates: ['message'],
    });
  } catch (e) {
    throw new HttpError(502, `Telegram webhook setup failed: ${(e as Error).message}`);
  }
  webhookReady.set(key, now());
}

/** Create a short-lived login request and return the t.me deep link to render as QR. */
export async function startTelegramLogin(env: Env, origin: string): Promise<LoginChallenge> {
  const bot = await loginBot(env);
  if (!bot) throw new HttpError(503, 'Telegram login is unavailable: add an active Bot with a username or set TG_LOGIN_BOT');
  await ensureWebhook(env, bot, origin);
  const nonce = newId(24);
  const pollId = randomToken(32);
  const t = now();
  const expiresAt = t + LOGIN_TTL_MS;
  await env.DB.prepare(
    'INSERT INTO login_requests (id, poll_hash, nonce_hash, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(newId(), await sha256Hex(pollId), await sha256Hex(nonce), 'pending', t, expiresAt).run();
  return {
    pollId,
    url: `https://t.me/${bot.username}?start=login_${nonce}`,
    botUsername: bot.username!,
    expiresAt,
  };
}

async function allowedUser(env: Env, bot: BotRow, userId: string): Promise<boolean> {
  const explicit = (env.TG_LOGIN_USERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (explicit.length) return explicit.includes(userId);
  // Default trust: only the creator of a configured storage channel can sign in.
  const channels = (await env.DB.prepare("SELECT id FROM channels WHERE status != 'dead'").all<{ id: string }>()).results;
  for (const ch of channels) {
    try {
      const member = await tgCall<{ status: string }>(bot.token, 'getChatMember', { chat_id: ch.id, user_id: Number(userId) });
      if (member.status === 'creator') return true;
    } catch {
      // user is not in this channel or Telegram rejected the lookup; try the next channel
    }
  }
  return false;
}

async function notify(bot: BotRow, chatId: number, text: string): Promise<void> {
  try {
    await tgCall(bot.token, 'sendMessage', { chat_id: chatId, text, disable_notification: true });
  } catch (e) {
    console.error('telegram login notify failed', (e as Error).message);
  }
}

/** Handle a Telegram Bot API webhook update for the QR login Bot. */
export async function handleTelegramWebhook(env: Env, botId: string, secret: string, update: TelegramUpdate | null): Promise<{ ok: true }> {
  const bot = (await allBots(env)).find((b) => b.id === botId);
  if (!bot || bot.status !== 'active' || !bot.token) throw new HttpError(404, 'bot not found');
  const expected = await webhookSecret(env, botId);
  if (!secret || !safeEqual(secret, expected)) throw new HttpError(401, 'unauthorized');

  const msg = update?.message;
  const text = msg?.text?.trim();
  if (!msg || !text || msg.chat?.type !== 'private' || typeof msg.from?.id !== 'number' || typeof msg.chat?.id !== 'number') return { ok: true };
  const match = /^\/start(?:@\w+)?\s+(login_[A-Za-z0-9_-]{8,64})(?:\s|$)/.exec(text);
  if (!match) return { ok: true };
  const nonce = match[1].slice('login_'.length);
  const userId = String(msg.from.id);
  const username = typeof msg.from.username === 'string' ? msg.from.username.slice(0, 64) : null;
  const chatId = msg.chat.id;

  const row = await env.DB.prepare("SELECT id, expires_at FROM login_requests WHERE nonce_hash = ? AND status = 'pending'")
    .bind(await sha256Hex(nonce)).first<{ id: string; expires_at: number }>();
  if (!row || row.expires_at <= now()) {
    await notify(bot, chatId, 'That tCloud login QR code is expired or invalid. Refresh the login page and try again.');
    return { ok: true };
  }
  if (!(await allowedUser(env, bot, userId))) {
    await notify(bot, chatId, 'This Telegram account is not allowed to sign in to tCloud.');
    return { ok: true };
  }
  const upd = await env.DB.prepare("UPDATE login_requests SET status = 'approved', user_id = ?, username = ? WHERE id = ? AND status = 'pending' AND expires_at > ?")
    .bind(userId, username, row.id, now()).run();
  if (upd.meta.changes === 1) {
    await notify(bot, chatId, 'Signed in to tCloud. You can return to your browser.');
  }
  return { ok: true };
}

/** Exchange an approved poll secret for a fresh admin API token (one-time). */
export async function pollTelegramLogin(env: Env, pollId: string): Promise<LoginPoll> {
  const row = await env.DB.prepare('SELECT id, status, user_id, username, expires_at FROM login_requests WHERE poll_hash = ?')
    .bind(await sha256Hex(pollId)).first<LoginRow>();
  if (!row) return { status: 'expired' };
  if (row.status === 'pending') return row.expires_at <= now() ? { status: 'expired' } : { status: 'pending' };
  if (row.status === 'consumed') return { status: 'consumed' };
  if (!row.user_id || row.expires_at <= now()) return { status: 'expired' };

  const t = now();
  const consumed = await env.DB.prepare("UPDATE login_requests SET status = 'consumed', consumed_at = ? WHERE id = ? AND status = 'approved' AND expires_at > ?")
    .bind(t, row.id, t).run();
  if (consumed.meta.changes !== 1) return { status: 'consumed' };

  const plain = `hxd_${newId(32)}`;
  const principalId = `tg_${row.user_id}`;
  const sessionId = newId();
  const name = row.username ? `Telegram @${row.username}` : `Telegram ${row.user_id}`;
  const enc = await sealApiToken(env, sessionId, plain);
  await env.DB.prepare(
    'INSERT INTO tg_sessions (id, user_id, name, token_hash, token_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(sessionId, row.user_id, name, await sha256Hex(plain), enc, t).run();
  forgetToken(principalId);
  return { status: 'approved', token: plain, user: { id: row.user_id, username: row.username } };
}

/** Revoke only the caller's Telegram session on logout; other devices and API tokens stay active. */
export async function logoutToken(env: Env, principalId: string, plainToken: string | null): Promise<boolean> {
  if (!principalId.startsWith('tg_') || !plainToken) return false;
  const userId = principalId.slice(3);
  const hash = await sha256Hex(plainToken);
  // Match the token hash so a slow logout cannot revoke a newer session for the same Telegram user.
  const legacy = await env.DB.prepare('DELETE FROM tokens WHERE id = ? AND token_hash = ?').bind(principalId, hash).run();
  const session = await env.DB.prepare('DELETE FROM tg_sessions WHERE user_id = ? AND token_hash = ?').bind(userId, hash).run();
  forgetToken(principalId);
  return (legacy.meta.changes ?? 0) + (session.meta.changes ?? 0) > 0;
}
