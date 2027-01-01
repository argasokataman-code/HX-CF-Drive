// Export metadata D1 lewat Worker admin API (tanpa Cloudflare API token).
// Dipakai .github/workflows/backup-worker.yml; format JSON sama dengan tombol Export/Import di dashboard.
// Pakai curl karena Bot Fight Mode bisa memblokir TLS fingerprint fetch Node.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const { BASE, ADMIN, OUT } = process.env;
if (!BASE || !ADMIN || !OUT) { console.error('butuh env BASE ADMIN OUT'); process.exit(2); }
const base = BASE.replace(/\/$/, '');

function api(path) {
  const out = execFileSync('curl', [
    '-sS', '--noproxy', '*', '--retry', '3', '--retry-delay', '3', '--max-time', '90',
    '-A', 'hx-cf-drive-backup/1', '-H', `Authorization: Bearer ${ADMIN}`,
    '-w', '\n%{http_code}', base + '/api/v1' + path,
  ], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const i = out.lastIndexOf('\n');
  const status = Number(out.slice(i + 1));
  const body = out.slice(0, i);
  if (status >= 400) throw new Error(`GET ${path} HTTP ${status}: ${body.slice(0, 200)}`);
  return JSON.parse(body);
}

const meta = api('/admin/export');
const tables = {};
let total = 0;
for (const t of meta.tables) {
  const rows = [];
  let after = null;
  do {
    const q = `/admin/export?table=${encodeURIComponent(t)}&limit=2000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ''}`;
    const r = api(q);
    rows.push(...r.rows);
    after = r.next;
  } while (after);
  tables[t] = rows;
  total += rows.length;
}
if (!Array.isArray(tables.nodes) || !tables.nodes.some((n) => n && n.id === 'root')) {
  throw new Error('export tidak valid: node root tidak ada');
}
writeFileSync(OUT, JSON.stringify({ format: meta.format, version: meta.version, exportedAt: Date.now(), tables }));
const counts = Object.fromEntries(meta.tables.map((t) => [t, tables[t].length]));
console.log(JSON.stringify({ rows: total, counts }));
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, `\nMetadata rows: ${total} (${meta.tables.join(', ')})\n`, { flag: 'a' });
}
