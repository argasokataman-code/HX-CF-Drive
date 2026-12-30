// 上传设置 (#22): 浏览器端图片压缩 / 转 WebP 的开关, 质量, 最长边
import { useEffect, useState } from 'react';
import { type CompressPrefs, getPrefs, setPrefs } from '../lib/compress';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Slider, Switch, toast, ToggleGroup, ToggleGroupItem } from '../ui';

const TTLS: [number, string][] = [[0, 'Never delete'], [3600, '1 hour'], [86400, '1 day'], [7 * 86400, '7 days'], [30 * 86400, '30 days']];

export function UploadSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [p, setP] = useState<CompressPrefs>(getPrefs);
  useEffect(() => { if (open) setP(getPrefs()); }, [open]);
  const set = (d: Partial<CompressPrefs>) => setP((x) => ({ ...x, ...d }));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload settings</DialogTitle>
          <DialogDescription>Applies to this browser only. Image compression runs in the browser, so it uses no server CPU; GIF, APNG, animated WebP and SVG are uploaded as-is, and the original is kept if compression makes the file larger.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field label="Compress images before upload" orientation="horizontal"><Switch checked={p.on} onCheckedChange={(v) => set({ on: v })} /></Field>
          <Field label="Convert to WebP" description="Off keeps the original format: JPEG / WebP are re-encoded at the chosen quality, PNG is only resized" orientation="horizontal" disabled={!p.on}>
            <Switch checked={p.webp} onCheckedChange={(v) => set({ webp: v })} />
          </Field>
          <Field label={`Quality ${Math.round(p.quality * 100)}`} disabled={!p.on}>
            <Slider disabled={!p.on} min={40} max={100} step={1} value={[Math.round(p.quality * 100)]} onValueChange={(v) => set({ quality: v[0] / 100 })} />
          </Field>
          <Field label="Auto-delete after upload" description="Applies to all uploaded files (not just images); once expired, access returns 410 and scheduled maintenance moves it to Trash">
            <ToggleGroup type="single" variant="outline" size="sm" value={String(p.ttl)} aria-label="Auto-delete after upload" onValueChange={(v) => v && set({ ttl: Number(v) })}>
              {TTLS.map(([sec, label]) => <ToggleGroupItem key={sec} value={String(sec)}>{label}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
          <Field label="Max edge (pixels)" description="Images larger than this are scaled down proportionally; 0 or empty means no resizing" disabled={!p.on}>
            <Input type="number" min={0} step={1} disabled={!p.on} value={p.maxEdge || ''} placeholder="0"
              onChange={(e) => set({ maxEdge: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={() => { setPrefs(p); toast.success('Upload settings saved'); onClose(); }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
