import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openToken } from '../src/drivers/tg';
import { HttpError } from '../src/lib/util';
import { api } from '../src/routes/api';

const app = new Hono();
app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String(e) }, 500)));
app.route('/', api);

type BotRow = { id: string; token: string; username: string | null; status: string; last_error: string | null; created_at: number };
type ChanRow = { id: string; status: string };

function fakeDb(bots: BotRow[], channels: ChanRow[] = [{ id: '-1001234567890', status: 'active' }]) {
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (sql.startsWith('SELECT id FROM bots') ? bots.find((b) => b.id === args[0]) ?? null : null),
    all: async () => (sql.includes('FROM channels') ? { results: channels.filter((c) => c.status === 'active').map(({ id }) => ({ id })) } : { results: [] }),
    run: async () => {
      if (sql.startsWith('UPDATE bots SET token = ?')) {
        const b = bots.find((x) => x.id === args[2]);
        if (b) Object.assign(b, { token: args[0], username: args[1], status: 'active', last_error: null });
      }
      return { meta: {} };
    },
  });
  return { prepare: (sql: string) => stmt(sql) };
}

const bot = (over: Partial<BotRow> = {}): BotRow => ({
  id: '123456', token: 'old', username: 'old_bot', status: 'dead', last_error: '401 Unauthorized', created_at: 1, ...over,
});

const call = (env: object, path: string, body: unknown) => app.request(path, {
  method: 'POST',
  headers: { Authorization: 'Bearer adm', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
}, { ADMIN_TOKEN: 'adm', SIGNING_KEY: 'secret', ...env });

function mockTg(me: { id: number; username: string } | '401') {
  const fn = vi.fn(async (url: string) => {
    if (url.includes('/getMe')) {
      if (me === '401') return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 });
      return Response.json({ ok: true, result: { ...me, is_bot: true } });
    }
    if (url.includes('/getChatMember')) return Response.json({ ok: true, result: { status: 'administrator', can_post_messages: true, can_delete_messages: true } });
    return Response.json({ ok: false, error_code: 404, description: 'Not Found' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('POST /admin/bots/:id/reconnect', () => {
  it('replaces the sealed token, clears the error and reactivates the same Bot', async () => {
    const bots = [bot()];
    const env = { DB: fakeDb(bots), SIGNING_KEY: 'secret' };
    mockTg({ id: 123456, username: 'reconnected_bot' });
    const res = await call(env, '/admin/bots/123456/reconnect', { token: '123456:NEW_TOKEN_abcdefghijklmnop' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: '123456', username: 'reconnected_bot', channels: { '-1001234567890': 'ok' } });
    expect(bots[0]).toMatchObject({ status: 'active', last_error: null, username: 'reconnected_bot' });
    expect(bots[0].token).toMatch(/^enc1:/);
    expect(bots[0].token).not.toContain('NEW_TOKEN');
    expect(await openToken(env as never, bots[0].token, '123456')).toBe('123456:NEW_TOKEN_abcdefghijklmnop');
  });

  it('rejects a token for a different Bot id without changing the row', async () => {
    const bots = [bot()];
    mockTg({ id: 999999, username: 'other_bot' });
    const res = await call({ DB: fakeDb(bots) }, '/admin/bots/123456/reconnect', { token: '999999:NEW_TOKEN_abcdefghijklmnop' });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toContain('token belongs to @other_bot');
    expect(bots[0]).toMatchObject({ token: 'old', status: 'dead', last_error: '401 Unauthorized' });
  });

  it('rejects malformed tokens before calling Telegram, unknown Bot 404', async () => {
    const bots = [bot()];
    const fetchMock = mockTg({ id: 123456, username: 'reconnected_bot' });
    expect((await call({ DB: fakeDb(bots) }, '/admin/bots/123456/reconnect', { token: 'not-a-token' })).status).toBe(400);
    expect((await call({ DB: fakeDb(bots) }, '/admin/bots/000000/reconnect', { token: '000000:NEW_TOKEN_abcdefghijklmnop' })).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps Telegram 401 to 400 and keeps the Bot dead', async () => {
    const bots = [bot()];
    mockTg('401');
    const res = await call({ DB: fakeDb(bots) }, '/admin/bots/123456/reconnect', { token: '123456:NEW_TOKEN_abcdefghijklmnop' });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toContain('Telegram rejected the token');
    expect(bots[0]).toMatchObject({ token: 'old', status: 'dead' });
  });
});
