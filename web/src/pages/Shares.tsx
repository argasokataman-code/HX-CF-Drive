// 分享管理: 列出分享链接, 复制, 编辑 (密码, 有效期, 启用 / 停用, 备注), 撤销
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Icon, IconButton } from '../components/Icon';
import { Meta, Page } from '../components/Shell';
import { type Column, DataTable } from '../components/Table';
import { fmtTime, type ShareRow, shares } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { Badge, toast } from '../ui';

const ShareEditDialog = lazy(() => import('../components/ShareEditDialog').then((m) => ({ default: m.ShareEditDialog })));

export function Shares() {
  const [rows, setRows] = useState<ShareRow[]>([]);
  const [editing, setEditing] = useState<ShareRow | null>(null);
  const [usedEdit, setUsedEdit] = useState(false);
  const edit = (s: ShareRow) => { setUsedEdit(true); setEditing(s); };
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await shares.list()).items);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const url = (id: string) => `${location.origin}${import.meta.env.BASE_URL}s/${id}`;
  const revoke = async (s: ShareRow) => {
    try {
      await shares.remove(s.id);
      toast.success('Revoked');
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const columns: Column<ShareRow>[] = [
    { key: 'name', header: 'File', sort: (s) => s.name.toLowerCase(),
      render: (s) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon name="share" className={s.disabled ? 'text-muted-foreground' : 'text-brand'} />
          <span className="grid min-w-0">
            <span className={s.disabled ? 'truncate text-muted-foreground line-through' : 'truncate'}>{s.name}</span>
            {s.remark && <span className="truncate text-xs text-muted-foreground">{s.remark}</span>}
          </span>
        </span>
      ) },
    { key: 'pw', header: 'Access', render: (s) => (s.disabled
      ? <Badge variant="outline" dot="muted">Disabled</Badge>
      : s.expires_at && s.expires_at < Date.now()
        ? <Badge variant="outline" dot="destructive">Expired</Badge>
        : s.max_downloads && (s.downloads ?? 0) >= s.max_downloads
          ? <Badge variant="outline" dot="destructive">Limit reached</Badge>
        : s.has_password
          ? <Badge variant="outline" dot="warning">Password</Badge>
          : <Badge variant="outline" dot="success">Public</Badge>) },
    { key: 'dl', header: 'Downloads', hideOnMobile: true, render: (s) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{s.max_downloads ? `${s.downloads ?? 0} / ${s.max_downloads}` : 'Unlimited'}</span> },
    { key: 'exp', header: 'Expires', hideOnMobile: true, sort: (s) => s.expires_at ?? Number.MAX_SAFE_INTEGER,
      render: (s) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{s.expires_at ? fmtTime(s.expires_at) : 'Never'}</span> },
    { key: 'at', header: 'Created', hideOnMobile: true, sort: (s) => s.created_at,
      render: (s) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{fmtTime(s.created_at)}</span> },
    { key: 'op', header: '', align: 'right', render: (s) => (
      <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
        <IconButton name="copy" label="Copy link" onClick={() => void copyText(url(s.id)).then((ok) => (ok ? toast.success('Link copied') : toast.error('Browser does not allow writing to clipboard')))} />
        <IconButton name="rename" label="Edit" onClick={() => edit(s)} />
        <IconButton name="trash" label="Revoke" danger onClick={() => void revoke(s)} />
      </div>
    ) },
  ];

  return (
    <Page
      eyebrow={<span>Drive / <span className="text-foreground">shares</span></span>}
      icon="share"
      title="Shares"
      meta={<><Meta icon="link">{rows.length} links</Meta><span className="hidden sm:inline">Revoked links stop working immediately</span></>}
    >
      <DataTable columns={columns} rows={rows} rowKey={(s) => s.id} loading={loading} emptyText="No shares yet. Create one from the files list." emptyIcon="share" onRowClick={edit} />
      {usedEdit && <Suspense fallback={null}><ShareEditDialog share={editing} onClose={() => setEditing(null)} onSaved={() => void load()} /></Suspense>}
    </Page>
  );
}
