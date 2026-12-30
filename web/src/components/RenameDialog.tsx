// 批量重命名 (#22): 序号模板 或 正则替换, 下方实时预览, 一次 /fs/batch 提交
import { useEffect, useMemo, useState } from 'react';
import { fs, type Node } from '../lib/api';
import { applyRename, type RenameRule } from '../lib/rename';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Switch, toast, ToggleGroup, ToggleGroupItem,
} from '../ui';

export function RenameDialog({ nodes, onClose, onDone }: { nodes: Node[] | null; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'seq' | 'regex'>('seq');
  const [template, setTemplate] = useState('{name}_{n}');
  const [start, setStart] = useState(1);
  const [pad, setPad] = useState(2);
  const [keepExt, setKeepExt] = useState(true);
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setBusy(false); }, [nodes]);

  const list = nodes ?? [];
  const rule: RenameRule = mode === 'seq' ? { mode, template, start, pad, keepExt } : { mode, find, replace, ignoreCase };
  const { out, err } = useMemo(() => {
    try { return { out: applyRename(list.map((n) => n.name), rule), err: '' }; } catch (e) { return { out: list.map((n) => n.name), err: (e as Error).message }; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, mode, template, start, pad, keepExt, find, replace, ignoreCase]);
  const changes = list.map((n, i) => ({ id: n.id, from: n.name, name: out[i] })).filter((x) => x.name !== x.from);
  const dup = new Set(out).size !== out.length;

  const submit = async () => {
    setBusy(true);
    try {
      const r = await fs.batch({ op: 'rename', items: changes.map(({ id, name }) => ({ id, name })) });
      if (r.failed.length) toast.error(`Could not rename ${r.failed.length} items: ${r.failed.slice(0, 3).map((f) => `${list.find((n) => n.id === f.id)?.name}: ${f.error}`).join('; ')}`);
      else toast.success(`Renamed ${r.ok} items`);
      onDone();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!nodes} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Batch rename {list.length} items</DialogTitle>
          <DialogDescription>Numbered in the order of the current list; regex uses JavaScript syntax, and $1 can be used in the replacement.</DialogDescription>
        </DialogHeader>
        <ToggleGroup type="single" variant="outline" size="sm" value={mode} aria-label="Rename mode" onValueChange={(v) => v && setMode(v as 'seq' | 'regex')}>
          <ToggleGroupItem value="seq">Sequence</ToggleGroupItem>
          <ToggleGroupItem value="regex">Regex</ToggleGroupItem>
        </ToggleGroup>
        {mode === 'seq' ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_6rem_6rem]">
            <Field label="Template" description="{n} number, {name} original name (without extension)"><Input value={template} onChange={(e) => setTemplate(e.target.value)} /></Field>
            <Field label="Start"><Input type="number" value={start} onChange={(e) => setStart(Math.floor(Number(e.target.value) || 0))} /></Field>
            <Field label="Digits"><Input type="number" min={0} max={8} value={pad} onChange={(e) => setPad(Math.min(8, Math.max(0, Math.floor(Number(e.target.value) || 0))))} /></Field>
            <Field label="Keep extension" orientation="horizontal"><Switch checked={keepExt} onCheckedChange={setKeepExt} /></Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Find (regex)" error={err || undefined}><Input value={find} placeholder="e.g. IMG_(\d+)" onChange={(e) => setFind(e.target.value)} /></Field>
            <Field label="Replace with"><Input value={replace} placeholder="e.g. photo_$1" onChange={(e) => setReplace(e.target.value)} /></Field>
            <Field label="Ignore case" orientation="horizontal"><Switch checked={ignoreCase} onCheckedChange={setIgnoreCase} /></Field>
          </div>
        )}
        <div className="max-h-56 overflow-auto rounded-lg border bg-background/50 p-2 font-mono text-xs" aria-label="Preview">
          {list.slice(0, 200).map((n, i) => (
            <div key={n.id} className="grid grid-cols-[1fr_auto_1fr] gap-2 py-0.5">
              <span className="truncate text-muted-foreground">{n.name}</span>
              <span className="text-muted-foreground">→</span>
              <span className={out[i] === n.name ? 'truncate text-muted-foreground' : 'truncate text-foreground'}>{out[i]}</span>
            </div>
          ))}
        </div>
        {dup && <p className="text-sm text-destructive">Duplicate new names. Please adjust the rule.</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!!err || dup || !changes.length} onClick={() => void submit()}>Rename {changes.length} items</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
