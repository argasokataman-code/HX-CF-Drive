// 接口清单: 前端文档页的数据源。改接口时同步改这里和 skills/hx-cf-drive/SKILL.md
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface Endpoint {
  method: Method;
  path: string;
  scope: 'read' | 'write' | 'admin' | 'stats' | 'public';
  desc: string;
  body?: string;
  resp?: string;
  curl?: string; // 省略时按 method/path/body 生成
}
export interface Group { id: string; title: string; note?: string; items: Endpoint[] }

export const GROUPS: Group[] = [
  {
    id: 'fs', title: 'Files & Folders',
    note: 'A node can be addressed by id or path; paths are relative to the token\'s root folder.',
    items: [
      { method: 'GET', path: '/api/v1/fs/list?path=/photos', scope: 'read', desc: 'List a folder (all children, folders first). Optional pagination: &limit=200 (1~1000) returns one page sorted by name bytes with next; pass &after=<next> for the next page. Each page reads only limit+1 rows', resp: '{"node":{...},"path":"/photos","children":[Node],"next":"b.png"}' },
      { method: 'GET', path: '/api/v1/fs/stat?path=/a.png', scope: 'read', desc: 'Node info', resp: '{"node":Node}' },
      { method: 'POST', path: '/api/v1/fs/mkdir', scope: 'write', desc: 'Create folders recursively', body: '{"path":"/photos/2026"}' },
      { method: 'POST', path: '/api/v1/fs/move', scope: 'write', desc: 'Move or rename', body: '{"path":"/a.png","toPath":"/photos","name":"b.png","overwrite":false}' },
      { method: 'POST', path: '/api/v1/fs/copy', scope: 'write', desc: 'Copy (metadata only, no data re-upload)', body: '{"path":"/a.png","toPath":"/backup"}' },
      { method: 'POST', path: '/api/v1/fs/batch', scope: 'write', desc: 'Batch operations (≤ 500 items): op = move / copy / delete / restore / rename. move/copy target via toPath or toParentId; rename uses items. Fixed 3~5 queries + one D1 batch (transaction), independent of item count. Items that fail validation (missing, out of scope, duplicate name, move into self) go into failed; the rest execute normally', body: '{"op":"move","ids":["<id1>","<id2>"],"toPath":"/backup","overwrite":false}', resp: '{"ok":2,"failed":[{"id":"...","error":"target exists"}],"nodes":[Node]}' },
      { method: 'POST', path: '/api/v1/fs/delete', scope: 'write', desc: 'Move to trash (folders only mark the top level)', body: '{"path":"/old"}' },
      { method: 'GET', path: '/api/v1/fs/trash', scope: 'write', desc: 'Trash list (restricted tokens see only their own root)', resp: '{"items":[Node & {deletedAt}]}' },
      { method: 'POST', path: '/api/v1/fs/restore', scope: 'write', desc: 'Restore (a numeric suffix is added if the name exists)', body: '{"id":"<nodeId>"}' },
      { method: 'POST', path: '/api/v1/fs/purge', scope: 'write', desc: 'Permanently delete one trash item; cleans up on the spot, and maintenance finishes anything left over', body: '{"id":"<nodeId>"}', resp: '{"nodes":1,"blobs":1,"more":0,"leftNodes":0,"leftBlobs":0}' },
      { method: 'POST', path: '/api/v1/fs/trash/empty', scope: 'write', desc: 'Empty the trash (restricted tokens only empty their own root)', resp: '{"nodes":3,"blobs":2,"more":0,"leftNodes":0,"leftBlobs":0}' },
      { method: 'GET', path: '/api/v1/fs/search?q=cat&type=image&dir=/photos&limit=50', scope: 'read', desc: 'Search: q fuzzy-matches file name, type filters by type (image / video / audio / doc / archive / other; MIME first, then extension). Provide at least one. dir (or dirId) searches only that folder subtree; rows read ≈ subtree size, cheaper than a full table scan. Rate limit: 6 per token per minute; excess returns 429', resp: '{"items":[Node & {path}]}' },
      { method: 'POST', path: '/api/v1/fs/link', scope: 'read', desc: 'Signed direct link, expiresIn in seconds, 0 means never expires', body: '{"path":"/a.png","expiresIn":0}', resp: '{"url":"https://.../f/<id>/a.png?e=0&s=..."}' },
      { method: 'POST', path: '/api/v1/fs/fetch', scope: 'write', desc: 'URL remote upload: the server pulls remote content and streams it straight to TG. ≤ 1 chunk (19 MiB) completes in one call; larger returns ticket + receipts + next, then use /uploads/fetch chunk by chunk to continue (remote must support Range), finishing with /uploads/commit', body: '{"url":"https://example.com/a.zip","path":"/dl","name":"a.zip"}', resp: '{"done":true,"node":Node,"url":"..."} or {"done":false,"ticket":"...","chunkCount":9,"receipts":[...],"next":1}' },
      { method: 'POST', path: '/api/v1/uploads/fetch', scope: 'write', desc: 'URL upload continuation: fetch chunk from with Range (native passthrough) and return a receipt; next = null means done. Zero D1 reads/writes', body: '{"ticket":"...","url":"https://example.com/a.zip","from":1}', resp: '{"receipts":[...],"next":2}' },
      { method: 'GET', path: '/api/v1/fs/stars', scope: 'read', desc: 'Starred list: each token has its own stars, newest first, with path and starredAt; deleted items are omitted. 2 queries', resp: '{"items":[Node & {path, starredAt}]}' },
      { method: 'POST', path: '/api/v1/fs/star', scope: 'read', desc: 'Star / unstar (on: false). 1 row write', body: '{"path":"/photos","on":true}', resp: '{"ok":true,"starred":true}' },
      { method: 'POST', path: '/api/v1/fs/expire', scope: 'write', desc: 'Auto-delete on expiry (TTL): expiresIn in seconds (60 ~ 10 years), null cancels. Access after expiry returns 410; scheduled maintenance moves it to trash (folders with their contents). Can also be set on upload: /upload?expiresIn=, and expiresIn on /uploads', body: '{"path":"/tmp/a.log","expiresIn":86400}', resp: '{"node":Node}' },
      { method: 'POST', path: '/api/v1/fs/links', scope: 'read', desc: 'Batch sign direct links (up to 200, returned in request order); ids that are not files or not accessible go into missing. 2 queries', body: '{"ids":["<id1>","<id2>"],"expiresIn":0}', resp: '{"items":[{"id":"...","name":"a.png","mime":"image/png","url":"..."}],"missing":[]}' },
      { method: 'GET', path: '/api/v1/files/<id>/content?v=<version>', scope: 'read', desc: 'Read content, supports Range and If-None-Match (weak ETag / multiple values); ?download=1 downloads as an attachment. Set v to the node\'s version (in list results); if still current, the response includes immutable for long-term browser caching' },
    ],
  },
  {
    id: 'upload', title: 'Upload',
    note: '≤ 19 MiB uses one-shot upload; larger files use chunks. Chunk endpoints keep no server state; the client stores the ticket and receipts to resume. Including sha256 enables instant upload.',
    items: [
      { method: 'POST', path: '/api/v1/upload?path=/picgo&rename=1', scope: 'write', desc: 'One-shot upload: raw body + ?name= (recommended; the Worker does not touch the bytes, ≤ 19 MiB per chunk, larger returns 413, use chunked upload), or multipart field file (forms ≤ 64 KiB can contain multiple files; larger streams straight to TG, single file only, ≤ 19 MiB)', resp: '{"url":"...","node":Node} or {"files":[...]}',
        curl: 'curl -H "Authorization: Bearer $TOKEN" --data-binary @a.png "$BASE/api/v1/upload?path=/picgo&name=a.png"' },
      { method: 'POST', path: '/api/v1/uploads', scope: 'write', desc: 'Chunked upload 1/3: initialize', body: '{"path":"/video","name":"a.mp4","size":52428800,"sha256":"<hex>","overwrite":false}',
        resp: '{"done":false,"ticket":"...","chunkSize":19922944,"chunkCount":3} or {"done":true,"node":Node}' },
      { method: 'PUT', path: '/api/v1/uploads/chunk?i=0&ticket=<ticket>', scope: 'write', desc: 'Chunked upload 2/3: raw bytes of chunk i, can run concurrently; on 429/503 retry per Retry-After', resp: '{"receipt":"..."}',
        curl: 'curl -X PUT -H "Authorization: Bearer $TOKEN" --data-binary @part0 "$BASE/api/v1/uploads/chunk?i=0&ticket=$TICKET"' },
      { method: 'POST', path: '/api/v1/uploads/commit', scope: 'write', desc: 'Chunked upload 3/3: submit all receipts; missing chunks return 400 and list their indices', body: '{"ticket":"...","receipts":["...","...","..."]}', resp: '{"node":Node,"url":"..."}' },
    ],
  },
  {
    id: 'random', title: 'Random Image',
    note: 'Disabled by default: set RANDOM_DIR (e.g. /random) in wrangler.toml or the Dashboard to enable; only images under that folder subtree are used. Orientation is determined by landscape / portrait (or 横屏 / 竖屏) subfolders. The image list is cached in isolate memory for 5 minutes.',
    items: [
      { method: 'GET', path: '/random?dir=&orientation=auto&type=img', scope: 'public', desc: 'Random image: type=img 302-redirects to a signed direct link valid for 1 hour (usable in <img>), type=url returns JSON; orientation=auto detects from UA, mobile gets portrait', resp: '302 Location: /f/<id>/a.jpg?... or {"url":"...","name":"a.jpg","orientation":"landscape"}',
        curl: 'curl -s "$BASE/random?type=url&orientation=portrait"' },
    ],
  },
  {
    id: 'share', title: 'Shares',
    items: [
      { method: 'POST', path: '/api/v1/shares', scope: 'read', desc: 'Create a share; password, expiry, and note are optional', body: '{"path":"/a.zip","password":"1234","expiresIn":604800,"remark":"for Xiao Ming"}', resp: '{"id":"...","url":"https://.../s/<id>"}' },
      { method: 'GET', path: '/api/v1/shares', scope: 'read', desc: 'Share list (includes has_password, expires_at, disabled, remark)' },
      { method: 'PATCH', path: '/api/v1/shares/<id>', scope: 'write', desc: 'Edit a share; only fields sent are changed: password (null removes it), expiresIn (seconds from now; null means never), disabled (access returns 410 after disabling), remark, maxDownloads (download limit; null means unlimited and uncounted; limit reached returns 410), resetDownloads (reset count). Changing the password invalidates the old password cookie', body: '{"disabled":false,"password":"new","expiresIn":259200,"remark":"for colleague"}', resp: '{"share":{...}}' },
      { method: 'DELETE', path: '/api/v1/shares/<id>', scope: 'write', desc: 'Revoke share' },
    ],
  },
  {
    id: 'mcp', title: 'MCP (AI Agent)',
    note: 'Model Context Protocol endpoint, a stateless subset of Streamable HTTP (returns JSON directly, no SSE). Auth is the same as REST; tools: list, stat, search, upload (≤ 1 MiB), link, share, forwarded in-process to the matching endpoints with the same scopes and quotas. Client setup in docs/INTEGRATION.md section 2.1.',
    items: [
      { method: 'POST', path: '/api/v1/mcp', scope: 'read', desc: 'JSON-RPC 2.0: initialize, tools/list, tools/call, ping; notifications return 202. Each tool requires the scopes of its matching endpoint (upload needs write)', body: '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"upload","arguments":{"dir":"/agent","name":"a.md","text":"# hi"}}}', resp: '{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"..."}],"structuredContent":{...}}}' },
    ],
  },
  {
    id: 'public', title: 'Public Access',
    note: 'No token required. /f has CORS enabled and can be embedded directly in img or video.',
    items: [
      { method: 'GET', path: '/f/<id>/<name>?e=0&s=<sig>', scope: 'public', desc: 'Signed direct link, supports Range' },
      { method: 'GET', path: '/s/<id>?p=<password>&path=<sub>', scope: 'public', desc: 'Share download; for folder shares use path to fetch a child file' },
      { method: 'GET', path: '/api/v1/version', scope: 'public', desc: 'Current deployed version, commit, and build time (computed from commit history, bumps automatically on each merge to main). Full changelog at /changelog.json', resp: '{"version":"0.9.0","commit":"<sha>","date":"2026-12-27T19:00:00+08:00","builtAt":"...","repo":"https://github.com/..."}' },
      { method: 'POST', path: '/api/v1/auth/telegram/start', scope: 'public', desc: 'Start Telegram QR login: sets the login Bot webhook and returns a 5-minute t.me deep link to render as QR plus pollId and expiresAt; rate limited to 20/min per IP', resp: '{"pollId":"...","url":"https://t.me/<bot>?start=login_<nonce>","botUsername":"my_bot","expiresAt":1766800000000}' },
      { method: 'POST', path: '/api/v1/auth/telegram/poll', scope: 'public', desc: 'Poll a QR login request; once the Telegram account is approved returns one-time admin token, otherwise pending / expired / consumed', body: '{"pollId":"..."}', resp: '{"status":"approved","token":"hxd_...","user":{"id":"123","username":"alice"}} or {"status":"pending"}' },
      { method: 'POST', path: '/api/v1/auth/logout', scope: 'read', desc: 'Log out current token: revokes only the caller Telegram session (tg_sessions row) while keeping shares and other devices; static admin and regular API tokens are unchanged', resp: '{"ok":true,"revoked":true}' },
    ],
  },
  {
    id: 'admin', title: 'Admin',
    items: [
      { method: 'GET', path: '/api/v1/admin/stats', scope: 'stats', desc: 'Usage, Bot and channel status, cumulative counters (the stats scope gives read access to this endpoint only, without Bot errors). Node and byte counts are snapshots written by the maintenance task every 6 hours; snapshotAt is the stats time', resp: '{"nodes":[{"kind":"file","n":120}],"blobs":{"n":98,"bytes":123456},"snapshotAt":1764300000000,"bots":[...],"channels":[...],"counters":{}}' },
      { method: 'GET', path: '/api/v1/me', scope: 'read', desc: 'Scopes and root folder of the current token (any valid token can call it; the frontend uses it to decide whether to call admin endpoints)', resp: '{"scopes":["read","write"],"rootId":"root"}' },
      { method: 'POST', path: '/api/v1/admin/channels', scope: 'admin', desc: 'Add a storage channel; returns whether each Bot is an admin', body: '{"id":"-1001234567890"}' },
      { method: 'PATCH', path: '/api/v1/admin/channels/<id>', scope: 'admin', desc: 'Set a channel to read-only or restore it', body: '{"status":"readonly"}' },
      { method: 'POST', path: '/api/v1/admin/bots', scope: 'admin', desc: 'Add Bot', body: '{"token":"123456:ABC..."}' },
      { method: 'POST', path: '/api/v1/admin/bots/<id>/reconnect', scope: 'admin', desc: 'Reconnect a dead or disabled Bot with a fresh token from BotFather (/token) for the same Bot id; reactivates it and clears the last error', body: '{"token":"123456:ABC..."}', resp: '{"id":"123456","username":"my_bot","channels":{"-100...":"ok"}}' },
      { method: 'DELETE', path: '/api/v1/admin/bots/<id>', scope: 'admin', desc: 'Disable Bot; ?force=1 deletes it permanently' },
      { method: 'GET', path: '/api/v1/admin/export?table=nodes&after=&limit=2000', scope: 'admin', desc: 'Metadata export: without table returns {format, tables}; with table returns one page, paged by primary-key cursor; next = null means the end. Backups include Bot Tokens and token hashes', resp: '{"table":"nodes","rows":[...],"next":["<id>"]}' },
      { method: 'POST', path: '/api/v1/admin/import', scope: 'admin', desc: 'Metadata import: ≤ 1000 rows per batch, overwrites the same primary key (INSERT OR REPLACE), 1 query', body: '{"table":"nodes","rows":[{...}]}', resp: '{"table":"nodes","written":1000}' },
      { method: 'POST', path: '/api/v1/admin/tokens', scope: 'admin', desc: 'Issue an API token. When TOKEN_ENC_KEY is configured, an encrypted copy of the plaintext is also stored so it can be viewed again later (revealable: true); otherwise the plaintext is returned only this once', body: '{"name":"picgo","scopes":["read","write"],"rootPath":"/picgo","expiresIn":31536000}', resp: '{"token":"hxd_...","revealable":true}' },
      { method: 'GET', path: '/api/v1/admin/tokens', scope: 'admin', desc: 'Token list. reveal: ok can be viewed again / legacy was created before this feature and must be recreated / off TOKEN_ENC_KEY is not configured; reveal_count and revealed_at record views', resp: '{"items":[{"id":"...","name":"picgo","root_path":"/picgo","reveal":"ok","reveal_count":1,"revealed_at":1766800000000}],"revealEnabled":true}' },
      { method: 'POST', path: '/api/v1/admin/tokens/<id>/reveal', scope: 'admin', desc: 'View a token\'s plaintext again. Each view is audited (count, time, Workers log event=token.reveal), max 10 per minute (429); legacy tokens 410, missing key 503', resp: '{"id":"...","token":"hxd_..."}' },
      { method: 'DELETE', path: '/api/v1/admin/tokens/<id>', scope: 'admin', desc: 'Revoke token' },
      { method: 'GET', path: '/api/v1/admin/topology?usage=0&check=0&fresh=0', scope: 'admin', desc: 'Bot and channel topology. Chunk stats (how many chunks each pair stores) require scanning all manifests and are only returned when usage=1 (cached 10 minutes, fresh=1 recomputes); without it usage is null (returned if this isolate happens to have unexpired stats). With check=1, each pair\'s admin permission is checked (1 TG call per pair, bounded by SUBREQ_BUDGET)', resp: '{"bots":[...],"channels":[...],"usage":[{"c":"-100...","b":"7123...","n":251,"bytes":4831838208}],"perms":{"7123...|-100...":"ok"}}' },
      { method: 'POST', path: '/api/v1/admin/maintenance', scope: 'admin', desc: 'Run cleanup immediately (expired trash, orphaned data)' },
    ],
  },
];

export function curlOf(e: Endpoint, base: string): string {
  const c = e.curl ?? [
    'curl',
    e.method === 'GET' ? '' : `-X ${e.method}`,
    e.scope === 'public' ? '' : '-H "Authorization: Bearer $TOKEN"',
    e.body ? `-H "Content-Type: application/json" -d '${e.body}'` : '',
    `"$BASE${e.path}"`,
  ].filter(Boolean).join(' ');
  return c.replaceAll('$BASE', base);
}
