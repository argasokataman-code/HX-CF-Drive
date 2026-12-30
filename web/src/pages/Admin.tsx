// 后台: 用量统计, Telegram 频道与 Bot, API 令牌, 手动维护
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, IconButton } from '../components/Icon';
import { PromptDialog, type PromptRequest } from '../components/PromptDialog';
import { TokenDialog, type TokenDialogRequest } from '../components/TokenDialog';
import { copyWithToast, MASK } from '../components/TokenUsage';
import { Meta, Page } from '../components/Shell';
import { type Column, DataTable } from '../components/Table';
import { Topology } from '../components/Topology';
import type { IconName } from '../icons';
import { admin, fmtSize, fmtTime, type Stats, type TokenRow } from '../lib/api';
import { Badge, Button, Card, confirmDialog, toast } from '../ui';

type Bot = Stats['bots'][number];
type Channel = Stats['channels'][number];

const dot = (s: string) => (s === 'active' ? 'success' : s === 'readonly' ? 'warning' : 'destructive') as 'success' | 'warning' | 'destructive';
const Status = ({ s }: { s: string }) => <Badge variant="outline" dot={dot(s)}>{s}</Badge>;

function Stat({ icon, label, value, hint }: { icon: IconName; label: string; value: string | number; hint?: string }) {
  return (
    <Card className="gap-1.5 p-3 md:p-4">
      <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
        {label}
        <Icon name={icon} className="size-3.5" />
      </div>
      <div className="text-xl font-semibold tabular-nums tracking-tight md:text-2xl">{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

/** onStats: 把这里拉到的用量交给侧栏, 不再让侧栏另发一次 /admin/stats */
export function Admin({ onStats }: { onStats: (s: Stats) => void }) {
  // 元数据导出 / 导入 (#22)
  const [backupBusy, setBackupBusy] = useState(false);
  const importPicker = useRef<HTMLInputElement>(null);
  const doExport = async () => {
    setBackupBusy(true);
    const id = toast.loading('Exporting…');
    try {
      const b = await admin.exportAll((m) => toast.loading(`Exporting… ${m}`, { id }));
      const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `hx-cf-drive-backup-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const n = Object.values(b.tables).reduce((s, r) => s + r.length, 0);
      toast.success(`Exported ${n} rows`, { id });
    } catch (e) {
      toast.error((e as Error).message, { id });
    } finally {
      setBackupBusy(false);
    }
  };
  const doImport = async (f: File) => {
    if (!(await confirmDialog({ title: `Import from ${f.name}?`, message: 'Records with the same id will be overwritten by the backup. Other existing records are not deleted.', confirmLabel: 'Import', danger: true }))) return;
    setBackupBusy(true);
    const id = toast.loading('Importing…');
    try {
      const n = await admin.importAll(JSON.parse(await f.text()), (m) => toast.loading(`Importing… ${m}`, { id }));
      toast.success(`Imported ${n} rows; node caches refresh within 60 seconds`, { id });
      await load(true);
    } catch (e) {
      toast.error((e as Error).message, { id });
    } finally {
      setBackupBusy(false);
    }
  };
  const [stats, setStats] = useState<Stats | null>(null);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [prompt, setPrompt] = useState<PromptRequest | null>(null);
  const [tokenDlg, setTokenDlg] = useState<TokenDialogRequest | null>(null);
  const [revealEnabled, setRevealEnabled] = useState(true);
  // 已点「显示」的令牌明文, 只在本页内存里, 60 秒后自动遮回
  const [plain, setPlain] = useState<Record<string, string>>({});
  const hideTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => () => { for (const t of hideTimers.current.values()) clearTimeout(t); }, []);
  const [busy, setBusy] = useState(false);

  // fresh: 后台操作之后强制重拉; 首次打开复用侧栏刚拉过的用量 (见 admin.stats)
  const load = useCallback(async (fresh = false) => {
    try {
      const [s, t] = await Promise.all([admin.stats(fresh), admin.tokens(fresh)]);
      setStats(s);
      setTokens(t.items);
      setRevealEnabled(t.revealEnabled !== false);
      onStats(s);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [onStats]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      await load(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const report = (r: Record<string, string>) => {
    const bad = Object.entries(r).filter(([, v]) => !v.startsWith('ok'));
    if (bad.length) toast.warning(bad.map(([k, v]) => `${k}: ${v}`).join('\n'), { duration: 10000 });
  };

  // 再次查看 (#46): 接口记审计并限流, 错误在这里提示
  const reveal = (t: TokenRow) => admin.revealToken(t.id).catch((e: Error) => { toast.error(e.message); throw e; });
  const toggle = async (t: TokenRow) => {
    if (plain[t.id]) { setPlain(({ [t.id]: _, ...rest }) => rest); return; }
    try {
      const v = await reveal(t);
      setPlain((p) => ({ ...p, [t.id]: v }));
      clearTimeout(hideTimers.current.get(t.id));
      hideTimers.current.set(t.id, setTimeout(() => setPlain(({ [t.id]: _, ...rest }) => rest), 60_000));
    } catch { /* 已提示 */ }
  };
  const openUsage = (t: TokenRow) => setTokenDlg({
    name: t.name, root: t.root_path, scopes: t.scopes.split(',').map((x) => x.trim()).join(', '),
    reveal: t.reveal === 'ok' ? () => (plain[t.id] ? Promise.resolve(plain[t.id]) : reveal(t)) : undefined,
  });
  const seenHint = (t: TokenRow) => (t.reveal_count ? `Viewed ${t.reveal_count} times, last at ${fmtTime(t.revealed_at ?? 0)}` : 'Never viewed');

  const count = (k: string) => stats?.nodes.find((x) => x.kind === k)?.n ?? 0;

  const channelCols: Column<Channel>[] = [
    { key: 'id', header: 'Channel ID', render: (c) => <code className="font-mono text-xs">{c.id}</code> },
    { key: 'title', header: 'Name', hideOnMobile: true, render: (c) => c.title },
    { key: 'status', header: 'Status', render: (c) => <Status s={c.status} /> },
    { key: 'op', header: '', align: 'right', render: (c) => (
      <Button size="xs" variant="ghost" onClick={() => void run(() => admin.setChannel(c.id, c.status === 'active' ? 'readonly' : 'active'), 'Updated')}>
        {c.status === 'active' ? 'Set to read-only' : 'Resume writes'}
      </Button>
    ) },
  ];
  const botCols: Column<Bot>[] = [
    { key: 'name', header: 'Bot', render: (b) => <span className="font-mono text-xs">{b.username ? `@${b.username}` : b.id}</span> },
    { key: 'status', header: 'Status', render: (b) => <Status s={b.status} /> },
    { key: 'err', header: 'Last error', hideOnMobile: true, render: (b) => <span className="text-xs text-muted-foreground">{b.last_error ?? ''}</span> },
    { key: 'op', header: '', align: 'right', render: (b) => (
      <span className="inline-flex">
        <IconButton name="refresh" label="Reconnect" onClick={() => setPrompt({
          title: `Reconnect ${b.username ? `@${b.username}` : b.id}`,
          note: 'In Telegram, open @BotFather and send /token for this Bot (use /newbot first if it was deleted), then paste the new token here. The same Bot id is required; existing channel files remain accessible.',
          fields: [{ key: 'token', label: 'New Bot Token', type: 'password', placeholder: '123456789:ABC...' }],
          okText: 'Reconnect',
          onOk: async (v) => {
            const r = await admin.reconnectBot(b.id, v.token.trim());
            report(r.channels);
            toast.success(`Reconnected @${r.username}`);
            await load(true);
          },
        })} />
        <IconButton name="close" label="Disable" danger onClick={() => void run(() => admin.removeBot(b.id), 'Disabled')} />
      </span>
    ) },
  ];
  const tokenCols: Column<TokenRow>[] = [
    { key: 'name', header: 'Name', render: (t) => t.name },
    { key: 'value', header: 'Token', render: (t) => t.reveal === 'ok' ? (
      <span className="flex items-center gap-0.5" title={seenHint(t)}>
        <code className="max-w-40 truncate font-mono text-xs sm:max-w-64">{plain[t.id] ?? MASK}</code>
        <IconButton name={plain[t.id] ? 'eyeOff' : 'eye'} label={plain[t.id] ? 'Hide' : 'Show'} onClick={() => void toggle(t)} />
        <IconButton name="copy" label="Copy" onClick={() => void copyWithToast(plain[t.id] ?? reveal(t), `Copied token ${t.name}`)} />
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">{t.reveal === 'legacy' ? 'Legacy token, cannot be viewed again' : 'Reveal is not enabled'}</span>
    ) },
    { key: 'root', header: 'Root folder', hideOnMobile: true, render: (t) => <code className="font-mono text-xs">{t.root_path}</code> },
    { key: 'scopes', header: 'Scopes', hideOnMobile: true, render: (t) => (
      <span className="flex flex-wrap gap-1">{t.scopes.split(',').map((s) => <Badge key={s} variant="secondary" className="font-mono">{s.trim()}</Badge>)}</span>
    ) },
    { key: 'exp', header: 'Expires', hideOnMobile: true, render: (t) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{t.expires_at ? fmtTime(t.expires_at) : 'Never'}</span> },
    { key: 'op', header: '', align: 'right', render: (t) => (
      <span className="inline-flex">
        <IconButton name="terminal" label="How to use" onClick={() => openUsage(t)} />
        <IconButton name="trash" label="Delete" danger onClick={() => void run(() => admin.removeToken(t.id), 'Deleted')} />
      </span>
    ) },
  ];

  return (
    <Page
      eyebrow={<span>Admin / <span className="text-foreground">admin</span></span>}
      icon="admin"
      title="Admin"
      meta={<><Meta icon="plane">Channels &amp; Bots</Meta><Meta icon="key">API Tokens</Meta></>}
      right={<Button size="sm" variant="outline" loading={busy} onClick={() => { setBusy(true); void run(admin.maintenance, 'Maintenance complete').finally(() => setBusy(false)); }}><Icon name="refresh" /><span className="hidden sm:inline">Run maintenance now</span></Button>}
    >
      <div className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">
        <Stat icon="fileText" label="Files" value={count('file')} />
        <Stat icon="folder" label="Folders" value={count('dir')} />
        <Stat icon="database" label="Storage after dedup" value={fmtSize(stats?.blobs.bytes ?? 0)} hint={`${stats?.blobs.n ?? 0} blobs${stats?.snapshotAt ? ` · as of ${fmtTime(stats.snapshotAt)}` : ''}`} />
        <Stat icon="plane" label="Available Bots" value={stats?.bots.filter((b) => b.status === 'active').length ?? 0} />
      </div>
      {/* Bot 或频道变了就重新拉拓扑; 用量到了再挂, 免得 key 从空变成实际值时拉两次 */}
      {stats && <Topology key={[...(stats?.bots ?? []), ...(stats?.channels ?? [])].map((x) => `${x.id}:${x.status}`).join(',')} />}
      <DataTable
        title="Telegram Channels"
        description="File chunks are stored in these channels. Read-only channels no longer accept new chunks."
        columns={channelCols}
        rows={stats?.channels ?? []}
        rowKey={(c) => c.id}
        emptyText="No channels yet"
        actions={
          <Button size="sm" variant="outline" onClick={() => setPrompt({
            title: 'Add channel', fields: [{ key: 'id', label: 'Channel ID', placeholder: '-100xxxxxxxxxx' }],
            onOk: async (v) => { const r = await admin.addChannel(v.id.trim()); report(r.bots); await load(true); },
          })}><Icon name="add" /><span className="hidden sm:inline">Add</span></Button>
        }
      />
      <DataTable
        title="Bot"
        columns={botCols}
        rows={stats?.bots ?? []}
        rowKey={(b) => b.id}
        emptyText="No Bots yet"
        actions={
          <Button size="sm" variant="outline" onClick={() => setPrompt({
            title: 'Add Bot', fields: [{ key: 'token', label: 'Bot Token', type: 'password' }],
            onOk: async (v) => { const r = await admin.addBot(v.token.trim()); report(r.channels); await load(true); },
          })}><Icon name="add" /><span className="hidden sm:inline">Add</span></Button>
        }
      />
      <DataTable
        title="API Tokens"
        description={`Tokens limited to a root folder can only see that folder; the Files page warns when files are deleted or moved out of it. ${revealEnabled ? 'Tokens can be viewed and copied again; every view is recorded.' : 'This deployment does not have TOKEN_ENC_KEY configured, so new tokens are shown only once (see docs/DEPLOY.md for setup).'}`}
        columns={tokenCols}
        rows={tokens}
        rowKey={(t) => t.id}
        emptyText="No tokens yet"
        actions={
          <Button size="sm" variant="outline" onClick={() => setPrompt({
            title: 'New token',
            fields: [
              { key: 'name', label: 'Name', placeholder: 'picgo' },
              { key: 'scopes', label: 'Scopes', description: 'Comma-separated: read, write, admin, stats', value: 'read,write' },
              { key: 'root', label: 'Root folder limit', value: '/' },
            ],
            onOk: async (v) => {
              const name = v.name.trim();
              const scopes = v.scopes.split(',').map((s) => s.trim()).filter(Boolean);
              const root = v.root.trim() || '/';
              const r = await admin.addToken(name, scopes, root);
              setTokenDlg({ name, root: r.root, scopes: r.scopes.join(', '), created: r.token, reveal: r.revealable ? () => Promise.resolve(r.token) : undefined });
              await load(true);
            },
          })}><Icon name="add" /><span className="hidden sm:inline">New</span></Button>
        }
      />
      <Card className="gap-3 p-4">
        <div className="grid gap-1">
          <span className="text-sm font-semibold">Metadata backup</span>
          <span className="text-xs text-muted-foreground">
            The directory tree, chunk manifests, shares, tokens, and Bots in D1 are the only data that cannot be regenerated (Telegram only stores chunks). Export it as JSON and keep it safe; import overwrites records with the same id and is suitable for restoring to a new deployment. Backups contain Bot Tokens, so store them securely.
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" loading={backupBusy} onClick={() => void doExport()}><Icon name="download" />Export JSON</Button>
          <Button size="sm" variant="outline" disabled={backupBusy} onClick={() => importPicker.current?.click()}><Icon name="upload" />Import from backup…</Button>
          <input ref={importPicker} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void doImport(f); }} />
        </div>
      </Card>
      <PromptDialog req={prompt} onClose={() => setPrompt(null)} />
      <TokenDialog req={tokenDlg} onClose={() => setTokenDlg(null)} />
    </Page>
  );
}
