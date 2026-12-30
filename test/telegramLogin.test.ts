import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidateBotCache } from '../src/drivers/tg';
import { clearAuthCaches, resolvePrincipal, tokenAlive } from '../src/lib/auth';
import { HttpError, sha256Hex } from '../src/lib/util';
import { api } from '../src/routes/api';
import { pub } from '../src/routes/public';
import { allowLoginStart, clearTelegramLoginCaches, logoutToken, webhookSecret } from '../src/services/telegramLogin';

interface LoginRow {
  id: string; poll_hash: string; nonce_hash: string; status: string;
  user_id: string | null; username: string | null; created_at: number; expires_at: number; consumed_at: number | null;
}
interface TokRow {
  id: string; name: string; token_hash: string; scopes: string; root_id: string;
  expires_at: number | null; created_at: number; token_enc: string | null;
}
interface SessionRow {
  id: string; user_id: string; name: string; token_hash: string;
  token_enc: string | null; created_at: number;
}

function fakeDb(opts: {
  bots?: { id: string; token: string; username: string | null; status: string }[];
  channels?: string[];
  tokens?: TokRow[];
  sessions?: SessionRow[];
} = {}) {
  const bots = opts.bots ?? [{ id: '123', token: '123:secret', username: 'tcloud_test_bot', status: 'active' }];
  const channels = opts.channels ?? ['-1001234567890'];
  const logins: LoginRow[] = [];
  const tokens: TokRow[] = opts.tokens ?? [];
  const sessions: SessionRow[] = opts.sessions ?? [];
  const fail = (sql: string) => { throw new Error(`unexpected SQL: ${sql}`); };
  const stmt = (sql: string, args: unknown[] = []): Record<string, unknown> => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => {
      if (sql.startsWith('SELECT id, token, username, status FROM bots')) return bots[0] ?? null;
      if (sql.startsWith('SELECT id, expires_at FROM login_requests')) return logins.find((r) => r.nonce_hash === args[0] && r.status === 'pending') ?? null;
      if (sql.startsWith('SELECT id, status, user_id, username, expires_at FROM login_requests')) return logins.find((r) => r.poll_hash === args[0]) ?? null;
      if (sql.startsWith('SELECT id, scopes, root_id, expires_at FROM tokens')) return tokens.find((t) => t.token_hash === args[0]) ?? null;
      if (sql.startsWith('SELECT user_id FROM tg_sessions WHERE token_hash = ?')) {
        const s = sessions.find((x) => x.token_hash === args[0]);
        return s ? { user_id: s.user_id } : null;
      }
      if (sql.startsWith('SELECT expires_at FROM tokens WHERE id = ?')) {
        const t = tokens.find((x) => x.id === args[0]);
        return t ? { expires_at: t.expires_at } : null;
      }
      if (sql.startsWith('SELECT 1 AS ok FROM tg_sessions WHERE user_id = ?')) {
        return sessions.some((x) => x.user_id === args[0]) ? { ok: 1 } : null;
      }
      return fail(sql);
    },
    all: async () => {
      if (sql.startsWith('SELECT id, token, username, status FROM bots')) return { results: bots };
      if (sql.startsWith('SELECT id FROM channels')) return { results: channels.map((id) => ({ id })) };
      return fail(sql);
    },
    run: async () => {
      if (sql.startsWith('INSERT INTO login_requests')) {
        logins.push({ id: String(args[0]), poll_hash: String(args[1]), nonce_hash: String(args[2]), status: String(args[3]), user_id: null, username: null, created_at: Number(args[4]), expires_at: Number(args[5]), consumed_at: null });
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith("UPDATE login_requests SET status = 'approved'")) {
        const r = logins.find((x) => x.id === args[2] && x.status === 'pending' && x.expires_at > Number(args[3]));
        if (!r) return { meta: { changes: 0 } };
        r.status = 'approved'; r.user_id = String(args[0]); r.username = args[1] ? String(args[1]) : null;
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith("UPDATE login_requests SET status = 'consumed'")) {
        const r = logins.find((x) => x.id === args[1] && x.status === 'approved' && x.expires_at > Number(args[2]));
        if (!r) return { meta: { changes: 0 } };
        r.status = 'consumed'; r.consumed_at = Number(args[0]);
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith('INSERT INTO tg_sessions')) {
        sessions.push({
          id: String(args[0]), user_id: String(args[1]), name: String(args[2]), token_hash: String(args[3]),
          token_enc: args[4] ? String(args[4]) : null, created_at: Number(args[5]),
        });
        return { meta: { changes: 1 } };
      }
      if (sql.startsWith('DELETE FROM tokens WHERE id = ? AND token_hash = ?')) {
        const i = tokens.findIndex((t) => t.id === args[0] && t.token_hash === args[1]);
        if (i >= 0) tokens.splice(i, 1);
        return { meta: { changes: i >= 0 ? 1 : 0 } };
      }
      if (sql.startsWith('DELETE FROM tg_sessions WHERE user_id = ? AND token_hash = ?')) {
        const i = sessions.findIndex((s) => s.user_id === args[0] && s.token_hash === args[1]);
        if (i >= 0) sessions.splice(i, 1);
        return { meta: { changes: i >= 0 ? 1 : 0 } };
      }
      return fail(sql);
    },
  });
  return { DB: { prepare: (sql: string) => stmt(sql) }, logins, tokens, sessions };
}

const app = new Hono();
app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message }, e.status as 400, e.headers) : c.json({ error: String(e) }, 500)));
app.route('/api/v1', api);
app.route('/', pub);

function mockTg(options: { creator?: number; allowed?: boolean } = {}) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = String(url).split('/').pop()!;
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    calls.push({ method, body });
    if (method === 'setWebhook') return Response.json({ ok: true, result: true });
    if (method === 'sendMessage') return Response.json({ ok: true, result: { message_id: 1 } });
    if (method === 'getChatMember') {
      const id = Number(body.user_id);
      const status = options.allowed === false ? 'member' : id === (options.creator ?? 111) ? 'creator' : 'member';
      return Response.json({ ok: true, result: { status } });
    }
    return Response.json({ ok: false, error_code: 404, description: 'Not Found' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const env = (db: ReturnType<typeof fakeDb>, extra: Record<string, unknown> = {}) => ({
  DB: db.DB, ADMIN_TOKEN: 'adm', SIGNING_KEY: 'signing', PUBLIC_URL: 'https://drive.example.com', TG_LOGIN_USERS: '111', ...extra,
});

const post = (e: object, path: string, body?: unknown, headers: Record<string, string> = {}) => app.request(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
}, e);

const start = async (e: object, headers: Record<string, string> = {}) => {
  const res = await post(e, '/api/v1/auth/telegram/start', undefined, headers);
  return { res, body: await res.json() as { pollId: string; url: string; expiresAt: number; botUsername: string } };
};

const updateFor = (nonceUrl: string, userId = 111, username = 'alice') => ({
  message: {
    text: `/start login_${new URL(nonceUrl).searchParams.get('start')!.slice('login_'.length)}`,
    chat: { id: userId, type: 'private' },
    from: { id: userId, username },
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
  invalidateBotCache();
  clearTelegramLoginCaches();
  clearAuthCaches();
});

describe('Telegram QR login', () => {
  it('starts a login with only hashes stored, sets the webhook, and approves via secret-authenticated webhook', async () => {
    const db = fakeDb();
    const e = env(db);
    const calls = mockTg();
    const { res, body } = await start(e);
    expect(res.status).toBe(200);
    expect(body.url).toMatch(/^https:\/\/t\.me\/tcloud_test_bot\?start=login_[A-Za-z0-9]{24}$/);
    expect(body.botUsername).toBe('tcloud_test_bot');
    expect(body.pollId).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(db.logins).toHaveLength(1);
    const stored = JSON.stringify(db.logins[0]);
    expect(stored).not.toContain(body.pollId);
    expect(stored).not.toContain('login_');
    expect(db.logins[0].poll_hash).toBe(await sha256Hex(body.pollId));
    expect(calls.find((c) => c.method === 'setWebhook')?.body).toEqual({
      url: 'https://drive.example.com/tg/webhook/123',
      secret_token: await webhookSecret(e, '123'),
      allowed_updates: ['message'],
    });

    const update = updateFor(body.url);
    const bad = await post(e, '/tg/webhook/123', update, { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' });
    expect(bad.status).toBe(401);
    expect(db.logins[0].status).toBe('pending');

    const good = await post(e, '/tg/webhook/123', update, { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(e, '123') });
    expect(good.status).toBe(200);
    expect(db.logins[0]).toMatchObject({ status: 'approved', user_id: '111', username: 'alice' });
    expect(calls.some((c) => c.method === 'sendMessage' && String(c.body.text).includes('Signed in'))).toBe(true);
  });

  it('polls once for an admin token through tg_sessions, keeps the stable Telegram principal id, and revokes it on logout', async () => {
    const db = fakeDb();
    const e = env(db);
    mockTg();
    const { body } = await start(e);
    const webhook = await post(e, '/tg/webhook/123', updateFor(body.url), { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(e, '123') });
    expect(webhook.status).toBe(200);

    const poll = await post(e, '/api/v1/auth/telegram/poll', { pollId: body.pollId });
    expect(poll.status).toBe(200);
    expect(poll.headers.get('cache-control')).toBe('no-store');
    const result = await poll.json() as { status: string; token: string; user: { id: string; username: string } };
    expect(result.status).toBe('approved');
    expect(result.token).toMatch(/^hxd_[A-Za-z0-9]{32}$/);
    expect(result.user).toEqual({ id: '111', username: 'alice' });
    expect(db.tokens).toHaveLength(0);
    expect(db.sessions).toHaveLength(1);
    expect(db.sessions[0]).toMatchObject({ user_id: '111', name: 'Telegram @alice' });
    expect(db.sessions[0].id).not.toBe('tg_111');
    expect(db.sessions[0].token_hash).toBe(await sha256Hex(result.token));
    expect(JSON.stringify(db.sessions[0])).not.toContain(result.token);
    const principal = await resolvePrincipal(e as never, result.token);
    expect(principal?.id).toBe('tg_111');
    expect([...principal!.scopes].sort()).toEqual(['admin', 'read', 'write']);

    const again = await (await post(e, '/api/v1/auth/telegram/poll', { pollId: body.pollId })).json() as { status: string; token?: string };
    expect(again).toEqual({ status: 'consumed' });
    expect(again.token).toBeUndefined();

    const logout = await post(e, '/api/v1/auth/logout', undefined, { Authorization: `Bearer ${result.token}` });
    expect(await logout.json()).toEqual({ ok: true, revoked: true });
    expect(db.sessions).toHaveLength(0);
    expect(await resolvePrincipal(e as never, result.token)).toBeNull();

    const adminLogout = await post(e, '/api/v1/auth/logout', undefined, { Authorization: 'Bearer adm' });
    expect(await adminLogout.json()).toEqual({ ok: true, revoked: false });
  });

  it('keeps concurrent sessions for the same Telegram account and logs out only the caller', async () => {
    const db = fakeDb();
    const e = env(db);
    mockTg();
    const login = async () => {
      const { body } = await start(e);
      await post(e, '/tg/webhook/123', updateFor(body.url), { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(e, '123') });
      const r = await (await post(e, '/api/v1/auth/telegram/poll', { pollId: body.pollId })).json() as { token: string };
      return r.token;
    };
    const first = await login();
    const second = await login();
    expect(first).not.toBe(second);
    expect(db.sessions).toHaveLength(2);
    expect((await resolvePrincipal(e as never, first))?.id).toBe('tg_111');
    expect((await resolvePrincipal(e as never, second))?.id).toBe('tg_111');
    expect(await tokenAlive(e as never, 'tg_111')).toBe(true);

    expect(await logoutToken(e as never, 'tg_111', first)).toBe(true);
    expect(db.sessions).toHaveLength(1);
    expect(db.sessions[0].token_hash).toBe(await sha256Hex(second));
    expect(await resolvePrincipal(e as never, first)).toBeNull();
    expect((await resolvePrincipal(e as never, second))?.id).toBe('tg_111');

    // A late duplicate logout for the first session cannot touch the second one.
    expect(await logoutToken(e as never, 'tg_111', first)).toBe(false);
    expect((await resolvePrincipal(e as never, second))?.id).toBe('tg_111');
    expect(await logoutToken(e as never, 'tg_111', second)).toBe(true);
    expect(db.sessions).toHaveLength(0);
    expect(await resolvePrincipal(e as never, second)).toBeNull();
    expect(await tokenAlive(e as never, 'tg_111')).toBe(false);
  });

  it('keeps migrated legacy tg_* tokens valid and removes both copies on logout', async () => {
    const legacyPlain = 'hxd_legacy';
    const hash = await sha256Hex(legacyPlain);
    const db = fakeDb({
      tokens: [{ id: 'tg_111', name: 'Telegram @alice', token_hash: hash, scopes: 'read,write,admin', root_id: 'root', expires_at: null, created_at: 1, token_enc: null }],
      sessions: [{ id: 'tg_111', user_id: '111', name: 'Telegram @alice', token_hash: hash, token_enc: null, created_at: 1 }],
    });
    const e = env(db);
    expect((await resolvePrincipal(e as never, legacyPlain))?.id).toBe('tg_111');
    expect(await tokenAlive(e as never, 'tg_111')).toBe(true);

    expect(await logoutToken(e as never, 'tg_111', legacyPlain)).toBe(true);
    expect(db.tokens).toHaveLength(0);
    expect(db.sessions).toHaveLength(0);
    expect(await resolvePrincipal(e as never, legacyPlain)).toBeNull();
    expect(await tokenAlive(e as never, 'tg_111')).toBe(false);
  });

  it('defaults authorization to the storage channel creator and ignores other Telegram users', async () => {
    const db = fakeDb();
    const e = env(db, { TG_LOGIN_USERS: '' });
    const calls = mockTg({ creator: 111 });
    const { body } = await start(e);

    const denied = await post(e, '/tg/webhook/123', updateFor(body.url, 222, 'mallory'), { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(e, '123') });
    expect(denied.status).toBe(200);
    expect(db.logins[0].status).toBe('pending');
    expect(calls.filter((c) => c.method === 'getChatMember')).toHaveLength(1);
    expect(calls.some((c) => c.method === 'sendMessage' && String(c.body.text).includes('not allowed'))).toBe(true);

    const allowed = await post(e, '/tg/webhook/123', updateFor(body.url, 111, 'owner'), { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(e, '123') });
    expect(allowed.status).toBe(200);
    expect(db.logins[0]).toMatchObject({ status: 'approved', user_id: '111', username: 'owner' });
  });

  it('returns expired for stale polls and supports explicit allowlisted users', async () => {
    const db = fakeDb();
    const e = env(db, { TG_LOGIN_USERS: '222' });
    mockTg();
    const { body } = await start(e);
    db.logins[0].expires_at = Date.now() - 1;
    const res = await post(e, '/api/v1/auth/telegram/poll', { pollId: body.pollId });
    expect(await res.json()).toEqual({ status: 'expired' });
  });

  it('throttles unauthenticated starts per IP', () => {
    clearTelegramLoginCaches();
    for (let i = 0; i < 20; i++) expect(allowLoginStart('203.0.113.9')).toBe(true);
    expect(allowLoginStart('203.0.113.9')).toBe(false);
    expect(allowLoginStart('203.0.113.10')).toBe(true);
  });
});
