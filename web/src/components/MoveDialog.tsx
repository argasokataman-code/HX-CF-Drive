// 移动到: 左边目录树选目标, 底部显示将要移到的完整路径
import { useEffect, useState } from 'react';
import type { Node } from '../lib/api';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenuItem, DropdownMenuSeparator } from '../ui';
import { Icon } from './Icon';
import { FolderTree } from './FolderTree';

const within = (p: string, dir: string) => dir === '/' || p === dir || p.startsWith(dir + '/');

export function MoveDialog({ nodes, from, onClose, onMove, copy = false }: {
  /** 复制模式 (#22 批量复制): 标题和按钮写 "复制", 允许选当前目录以外的任何目录 */
  copy?: boolean;
  /** 要移动的项目; 为空时不显示 */
  nodes: (Node & { fullPath: string })[] | null;
  /** 它们现在所在的目录 */
  from: string;
  onClose: () => void;
  onMove: (to: string) => Promise<void>;
}) {
  const [to, setTo] = useState(from);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setTo(from); setErr(''); }, [nodes, from]);
  const dirs = (nodes ?? []).filter((n) => n.kind === 'dir').map((n) => n.fullPath);
  const label = nodes?.length === 1 ? nodes[0].name : `${nodes?.length ?? 0} items`;

  const submit = async (dest = to) => {
    setBusy(true);
    setErr('');
    try {
      await onMove(dest);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!nodes} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy ? 'Copy' : 'Move'} {label}</DialogTitle>
          <DialogDescription>Choose a destination folder. Double-click or click the arrow to expand.</DialogDescription>
        </DialogHeader>
        <div className="max-h-80 overflow-y-auto rounded-lg border bg-background/50 p-1.5">
          <FolderTree value={to} onChange={setTo} disabled={(p) => dirs.some((d) => within(p, d))} menu={(p, t) => (
            <>
              <DropdownMenuItem disabled={t.disabled || p === from} onSelect={() => { setTo(p); void submit(p); }}><Icon name={copy ? 'copy' : 'move'} /> {copy ? 'Copy here' : 'Move here'}</DropdownMenuItem>
              <DropdownMenuItem disabled={t.disabled} onSelect={() => setTo(p)}><Icon name="check" /> Select as destination</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={t.toggle}><Icon name={t.open ? 'folder' : 'tree'} /> {t.open ? 'Collapse' : 'Expand'}</DropdownMenuItem>
            </>
          )} />
        </div>
        <p className="truncate font-mono text-xs text-muted-foreground">
          {from} <span className="px-1">→</span> <span className="text-foreground">{to}</span>
        </p>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={to === from} onClick={() => void submit()}>{copy ? 'Copy here' : 'Move here'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
