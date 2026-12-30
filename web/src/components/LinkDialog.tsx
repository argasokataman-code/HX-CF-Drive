// 复制链接弹窗 (#22): 一个或一批文件的永久直链, 可选 URL / Markdown / HTML / BBCode, 一键复制全部
import { useEffect, useState } from 'react';
import { fs, type Node } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { FORMATS, formatLinks, type LinkFormat, type LinkItem } from '../lib/linkfmt';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Textarea, toast, ToggleGroup, ToggleGroupItem } from '../ui';
import { Icon } from './Icon';

const BATCH = 200;

const KEY = 'hxd_linkfmt';
const lastFormat = (): LinkFormat => {
  const v = localStorage.getItem(KEY);
  return FORMATS.some((x) => x.id === v) ? (v as LinkFormat) : 'url';
};
const rememberFormat = (f: LinkFormat) => localStorage.setItem(KEY, f);


export function LinkDialog({ nodes, onClose }: { nodes: Node[] | null; onClose: () => void }) {
  const [fmt, setFmt] = useState<LinkFormat>(lastFormat);
  const [items, setItems] = useState<LinkItem[] | null>(null);
  const [err, setErr] = useState('');
  const files = (nodes ?? []).filter((n) => n.kind === 'file');
  const key = files.map((n) => n.id).join(',');

  useEffect(() => {
    if (!key) { setItems(null); return; }
    let live = true;
    setItems(null);
    setErr('');
    (async () => {
      const ids = key.split(',');
      const out: (LinkItem & { id: string })[] = [];
      // 每批 200 个一次请求 (POST /fs/links)
      for (let i = 0; i < ids.length; i += BATCH) out.push(...(await fs.links(ids.slice(i, i + BATCH), 0)).items);
      // 按选中的顺序
      const order = new Map(ids.map((id, i) => [id, i]));
      out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      if (live) setItems(out);
    })().catch((e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [key]);

  const text = items ? formatLinks(items, fmt) : '';
  const skipped = (nodes?.length ?? 0) - files.length;
  return (
    <Dialog open={!!nodes} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{files.length > 1 ? `Copy links for ${files.length} files` : `Copy link for ${files[0]?.name ?? ''}`}</DialogTitle>
          <DialogDescription>Permanent direct links, accessible without a token; they stop working if the token that issued them is revoked.{skipped > 0 ? ` Skipped ${skipped} folders.` : ''}</DialogDescription>
        </DialogHeader>
        <ToggleGroup type="single" variant="outline" size="sm" value={fmt} aria-label="Link format"
          onValueChange={(v) => { if (v) { setFmt(v as LinkFormat); rememberFormat(v as LinkFormat); } }}>
          {FORMATS.map((f) => <ToggleGroupItem key={f.id} value={f.id}>{f.label}</ToggleGroupItem>)}
        </ToggleGroup>
        <Textarea readOnly aria-label="Links" className="max-h-72 min-h-28 font-mono text-xs" value={err || (items ? text : 'Generating…')} onFocus={(e) => e.currentTarget.select()} />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="button" disabled={!items?.length} onClick={() => void copyText(text).then((ok) => { if (!ok) { toast.error('The browser blocked clipboard access. Please copy manually from the box above.'); return; } toast.success(`Copied ${items!.length} links`); onClose(); })}>
            <Icon name="copy" /> Copy{items && items.length > 1 ? ' all' : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
