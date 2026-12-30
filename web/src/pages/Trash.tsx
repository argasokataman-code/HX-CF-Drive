// 回收站: 列出已删除的顶层节点, 可恢复或彻底删除 (目录连同子项)。超期由定时维护清理
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Meta, Page } from '../components/Shell';
import { type Column, DataTable } from '../components/Table';
import { fileIcon } from '../icons';
import { fmtSize, fmtTime, fs, type Node, type PurgeResult } from '../lib/api';
import { Button, confirmDialog, toast } from '../ui';

export function Trash() {
  const [rows, setRows] = useState<Node[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows((await fs.trash()).items);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const restore = async (n: Node) => {
    try {
      await fs.restore(n.id);
      toast.success(`Restored ${n.name}`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /** 批量恢复 (#22): 一个请求, 服务端一个 D1 batch */
  const restoreMany = async (items: Node[], clear: () => void) => {
    try {
      const r = await fs.batch({ op: 'restore', ids: items.map((n) => n.id) });
      if (r.failed.length) toast.error(`${r.failed.length} items could not be restored: ${r.failed[0].error}`);
      else toast.success(`Restored ${r.ok} items`);
      clear();
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const done = (r: PurgeResult, what: string) => {
    toast.success(r.more ? `${what}; ${r.leftNodes + r.leftBlobs} items still queued, scheduled maintenance will clean them up` : what);
  };

  const purge = async (n: Node) => {
    if (!(await confirmDialog({ title: `Delete ${n.name} forever?`, message: 'This cannot be undone.', confirmLabel: 'Delete forever', danger: true }))) return;
    try {
      done(await fs.purge(n.id), `Deleted ${n.name} forever`);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const empty = async () => {
    if (!(await confirmDialog({
      title: 'Empty Trash?', message: 'Everything in Trash will be deleted forever. This cannot be undone.', confirmLabel: 'Empty', danger: true, confirmText: 'Empty Trash',
    }))) return;
    try {
      done(await fs.emptyTrash(), 'Trash emptied');
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const columns: Column<Node>[] = [
    { key: 'name', header: 'Name', sort: (n) => n.name.toLowerCase(), render: (n) => {
      const fi = fileIcon(n.kind, n.mime, n.name);
      return <span className="flex min-w-0 items-center gap-2.5"><Icon as={fi.icon} className={fi.tone} /><span className="truncate">{n.name}</span></span>;
    } },
    { key: 'size', header: 'Size', align: 'right', hideOnMobile: true, sort: (n) => n.size,
      render: (n) => <span className="tabular-nums text-muted-foreground">{n.kind === 'dir' ? '—' : fmtSize(n.size)}</span> },
    { key: 'at', header: 'Deleted', hideOnMobile: true, sort: (n) => n.deletedAt ?? 0,
      render: (n) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{n.deletedAt ? fmtTime(n.deletedAt) : ''}</span> },
    { key: 'op', header: '', align: 'right', render: (n) => (
      <span className="inline-flex gap-1.5">
        <Button size="xs" variant="outline" onClick={() => void restore(n)}><Icon name="restore" /><span className="hidden sm:inline">Restore</span></Button>
        <Button size="xs" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => void purge(n)}><Icon name="trash" /><span className="hidden sm:inline">Delete forever</span></Button>
      </span>
    ) },
  ];

  return (
    <Page
      eyebrow={<span>Drive / <span className="text-foreground">trash</span></span>}
      icon="trash"
      title="Trash"
      meta={<><Meta icon="fileText">{rows.length} items</Meta><Meta icon="restore">Kept for 7 days</Meta></>}
      right={<Button size="sm" variant="outline" disabled={!rows.length} onClick={() => void empty()}><Icon name="trash" /><span className="hidden sm:inline">Empty</span></Button>}
    >
      <DataTable columns={columns} rows={rows} rowKey={(n) => n.id} loading={loading} emptyText="Trash is empty" emptyIcon="trash" selectable
        bulkActions={(sel, clear) => (
          <Button size="sm" variant="outline" aria-label="Restore selected" onClick={() => void restoreMany(sel, clear)}><Icon name="restore" /><span className="hidden sm:inline">Restore</span></Button>
        )} />
    </Page>
  );
}
