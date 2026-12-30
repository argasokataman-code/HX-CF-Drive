/** Public login helpers: Telegram QR login start/poll and session logout. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { publicOrigin } from '../env';
import { extractToken, requireScope } from '../lib/auth';
import { HttpError } from '../lib/util';
import { allowLoginStart, logoutToken, pollTelegramLogin, startTelegramLogin } from '../services/telegramLogin';

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/telegram/start', async (c) => {
  if (!allowLoginStart(c.req.header('cf-connecting-ip') ?? '')) {
    throw new HttpError(429, 'too many login attempts, try again later', { 'Retry-After': '60' });
  }
  const out = await startTelegramLogin(c.env, publicOrigin(c.env, c.req.url));
  return c.json(out, 200, { 'Cache-Control': 'no-store' });
});

authRoutes.post('/telegram/poll', async (c) => {
  const b = await c.req.json<{ pollId?: unknown }>();
  const pollId = typeof b.pollId === 'string' ? b.pollId.trim() : '';
  if (!pollId || pollId.length > 128) throw new HttpError(400, 'pollId required');
  return c.json(await pollTelegramLogin(c.env, pollId), 200, { 'Cache-Control': 'no-store' });
});

authRoutes.post('/logout', requireScope(), async (c) => {
  const revoked = await logoutToken(c.env, c.get('principal').id, extractToken(c.req.raw));
  return c.json({ ok: true, revoked }, 200, { 'Cache-Control': 'no-store' });
});
