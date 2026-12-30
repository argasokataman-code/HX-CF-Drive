---
name: hx-cf-drive
description: Use HX-CF-Drive (a cloud drive built on Cloudflare Workers and Telegram storage) to upload, download, list folders, search, create direct links, and share files. Use when the user wants to store files in HX-CF-Drive, retrieve files from it, generate image hosting links, or integrate with its REST/WebDAV API.
---

# HX-CF-Drive

A cloud drive running on Cloudflare Workers: file data is split into chunks stored in Telegram channels, and the folder tree lives in D1. Exposes a REST API, WebDAV, and signed direct links.

## Required input

- `BASE`: service URL, e.g. `https://drive.example.com` (no trailing slash)
- `TOKEN`: API token (`hxd_...`). Ask the user only for a **restricted token**, never an admin token. The token may only have access to a subfolder; all paths are relative to its root.

Prefer reading these from the `HXD_BASE` and `HXD_TOKEN` environment variables; if missing, ask the user. Do not write tokens into code, logs, or commits.

## Preferred: use the bundled CLI script

`scripts/hxd.mjs` has no dependencies, runs on Node 18+, and handles chunking, instant uploads, and 429 retries:

```bash
export HXD_BASE=https://drive.example.com HXD_TOKEN=hxd_...
node scripts/hxd.mjs ls /photos
node scripts/hxd.mjs put ./a.mp4 /video          # any size; automatic chunking + SHA-256 instant upload
node scripts/hxd.mjs get /video/a.mp4 ./a.mp4    # automatic Range resume
node scripts/hxd.mjs link /photos/a.png          # permanent direct link, ready for Markdown
node scripts/hxd.mjs mkdir /photos/2026
node scripts/hxd.mjs mv /a.png /photos [new-name]
node scripts/hxd.mjs rm /old                     # moves to Trash
node scripts/hxd.mjs search cat
node scripts/hxd.mjs share /a.zip [password] [days]
```

Output is JSON, easy to parse.

## Calling the REST API directly

Authentication: `Authorization: Bearer $TOKEN`. Errors use `{"error":"..."}`. **On 429 and 503, read `Retry-After` seconds and retry**; do not replay immediately.

| Operation | Request |
| --- | --- |
| Current token | `GET /api/v1/me` → `{"scopes":["read","write"],"rootId":"..."}` (no DB query; use it to check what you can do instead of probing for 403) |
| Version | `GET /api/v1/version` (no token required) → `{"version":"0.9.0","commit":"...","builtAt":"..."}`; changelog at `/changelog.json` |
| List folder | `GET /api/v1/fs/list?path=/a`; for large folders, paginate with `&limit=1~1000`; response includes `next`; pass `&after=<next>` for the next page; stop when `next` is absent |
| Node info | `GET /api/v1/fs/stat?path=/a/b.png` |
| Create folder | `POST /api/v1/fs/mkdir {"path":"/a/b"}` |
| Move / rename | `POST /api/v1/fs/move {"path":"/x","toPath":"/dir","name":"y","overwrite":false}` |
| Delete | `POST /api/v1/fs/delete {"path":"/x"}` (moves to Trash; restore is available) |
| Search | `GET /api/v1/fs/search?q=kw&type=image&dir=/x` (at least one of q/type; type: image, video, audio, doc, archive, other; with dir it scans only that subtree and is cheaper; 6 requests per token per minute; if the folder is known, prefer list then filter locally) |
| Direct link | `POST /api/v1/fs/link {"path":"/x","expiresIn":0}` → `{"url"}` |
| MCP | `POST /api/v1/mcp` (JSON-RPC, tools list / stat / search / upload / link / share, same auth); MCP-capable agents can configure it as a remote HTTP server |
| Batch operations | `POST /api/v1/fs/batch {"op":"move|copy|delete|restore|rename","ids":[...],"toPath":"/x"}`; rename uses `"items":[{"id","name"}]` → `{"ok","failed":[{id,error}]}` (≤ 500 items) |
| Batch direct links | `POST /api/v1/fs/links {"ids":[...],"expiresIn":0}` → `{"items":[{id,name,mime,url}],"missing":[]}` (≤ 200 items) |
| Chunk manifest | `GET /api/v1/fs/manifest?id=<id>` → `{"size","chunkSize","chunks":[{"bot","fileId","size"}]}` |
| Read content | `GET /api/v1/files/<id>/content` (supports Range); with `?v=<version>` matching the current version it returns `immutable` for long-term caching |
| Small file upload | `POST /api/v1/upload?path=/dir&rename=1` multipart field `file` |
| Share | `POST /api/v1/shares {"path":"/x","password":"","expiresIn":604800}` |
| Edit share | `PATCH /api/v1/shares/<id> {"disabled":true,"remark":"..","password":null,"expiresIn":null}` (only sent fields change) |

Node fields: `id, name, kind ("dir"|"file"), size, mime, parentId, createdAt, updatedAt` (millisecond timestamps), `version` (file content version, i.e. content hash id; changes after overwrite upload; null for folders).

- Paginated order is name byte order (folders are no longer first); without `limit`, all items are returned at once with folders first and case-insensitive name sorting.
- Caching: use `version` as the cache key; `ETag` is also `version`; send `If-None-Match` (may include a `W/` prefix or multiple values) and get 304 when unchanged.

### Large file upload (required for > 19 MiB)

```
1. POST /api/v1/uploads {"path":"/dir","name":"a.mp4","size":N,"sha256":"<optional hex>"}
   → {"done":true,"node"}            instant upload done, stop
   → {"done":false,"ticket","chunkSize","chunkCount"}
2. For i in 0..chunkCount-1:
   PUT /api/v1/uploads/chunk?i=<i>&ticket=<ticket>   body = chunk i of the file (every chunk exactly chunkSize, except the last)
   → {"receipt"}                     keep the receipt; at most 2 in flight
   (Optional, recommended when there are more than 256 chunks) For each full group of 256 chunks (group g = chunks g*256 .. g*256+255; last group may be shorter):
   POST /api/v1/uploads/fold {"ticket","receipts":[all receipts in this group]}  → {"fold"}   then discard this group's receipts
3. POST /api/v1/uploads/commit {"ticket","receipts":[remaining individual receipts],"folds":[aggregate receipts]}  → {"node","url"}
```

The ticket is valid for 24 hours; the server keeps no intermediate state, so after an interruption reuse the same ticket, upload missing chunks, and commit.
Instant upload only recognizes hashes registered by this token or an admin; for restricted tokens, instant-uploading an admin file also requires it to be inside their own root folder.

### Large file download

A single response returns at most about 456 MB; larger requests return 206 truncated. Continue from the end position in `Content-Range` with `Range: bytes=<end+1>-` until `size` bytes are received. After an interruption, resume with a Range starting at the number of bytes already written (optionally send `If-Range: <ETag>`; if content changed, the server returns 200 with the whole file).

Tokens may only be sent in the `Authorization: Bearer` header; `?token=` is not supported. Internal server errors return only `{"error":"internal error","requestId"}`.

## Notes

- One-shot `POST /api/v1/upload` raw body is limited to 19 MiB (one chunk); use chunked upload for larger files. WebDAV PUT single request body limit is 100 MB (Cloudflare free plan).
- Deleting a folder marks only the top level and takes effect immediately for children; Trash keeps items for about 7 days.
- Direct links `/f/...` are public and CORS-enabled; confirm the user is willing to make the file public before creating one.
- Online API docs: `$BASE/#/docs`; this file is also served at `$BASE/skill.md`.
