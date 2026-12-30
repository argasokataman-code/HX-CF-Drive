// 编辑分享 (#22): 启用 / 停用, 备注, 密码 (不变 / 新密码 / 去掉), 有效期 (不变 / 永久 / 从现在起 N 天)
import { useEffect, useState } from 'react';
import { fmtTime, type SharePatch, type ShareRow, shares } from '../lib/api';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Switch, toast, ToggleGroup, ToggleGroupItem,
} from '../ui';

export function ShareEditDialog({ share, onClose, onSaved }: { share: ShareRow | null; onClose: () => void; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(true);
  const [remark, setRemark] = useState('');
  const [pwMode, setPwMode] = useState<'keep' | 'set' | 'none'>('keep');
  const [pw, setPw] = useState('');
  const [expMode, setExpMode] = useState<'keep' | 'never' | 'days'>('keep');
  const [days, setDays] = useState('7');
  const [maxDl, setMaxDl] = useState('');
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!share) return;
    setEnabled(!share.disabled);
    setRemark(share.remark ?? '');
    setPwMode('keep');
    setPw('');
    setExpMode('keep');
    setDays('7');
    setMaxDl(share.max_downloads ? String(share.max_downloads) : '');
    setReset(false);
  }, [share]);

  const save = async () => {
    if (!share) return;
    const patch: SharePatch = {};
    if (enabled === !!share.disabled) patch.disabled = !enabled;
    if (remark.trim() !== (share.remark ?? '')) patch.remark = remark.trim() || null;
    if (pwMode === 'set') {
      if (!pw) { toast.error('Please enter a new password'); return; }
      patch.password = pw;
    } else if (pwMode === 'none') patch.password = null;
    if (expMode === 'never') patch.expiresIn = null;
    else if (expMode === 'days') {
      const d = Number(days);
      if (!(d > 0)) { toast.error('Days must be greater than 0'); return; }
      patch.expiresIn = Math.round(d * 86400);
    }
    const md = maxDl.trim() ? Number(maxDl) : null;
    if (md !== null && !(Number.isInteger(md) && md >= 1)) { toast.error('Download limit must be a positive integer, or leave blank for unlimited'); return; }
    if (md !== (share.max_downloads ?? null)) patch.maxDownloads = md;
    if (reset) patch.resetDownloads = true;
    if (!Object.keys(patch).length) { onClose(); return; }
    setBusy(true);
    try {
      await shares.update(share.id, patch);
      toast.success('Share updated');
      onSaved();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!share} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit share {share?.name}</DialogTitle>
          <DialogDescription>The link stays the same. After a password change, visitors who already entered the old password must enter the new one.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field label="Enabled" description='When disabled, access returns "Share disabled". You can re-enable it anytime.' orientation="horizontal">
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </Field>
          <Field label="Note" description="Only visible to you"><Input value={remark} maxLength={200} onChange={(e) => setRemark(e.target.value)} /></Field>
          <Field label={`Access password (current: ${share?.has_password ? 'set' : 'none'})`}>
            <ToggleGroup type="single" variant="outline" size="sm" value={pwMode} aria-label="Access password" onValueChange={(v) => v && setPwMode(v as typeof pwMode)}>
              <ToggleGroupItem value="keep">Keep</ToggleGroupItem>
              <ToggleGroupItem value="set">Set new password</ToggleGroupItem>
              <ToggleGroupItem value="none" disabled={!share?.has_password}>Remove password</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          {pwMode === 'set' && <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>}
          <Field label={`Expiry (current: ${share?.expires_at ? `${fmtTime(share.expires_at)}` : 'Never'})`}>
            <ToggleGroup type="single" variant="outline" size="sm" value={expMode} aria-label="Expiry" onValueChange={(v) => v && setExpMode(v as typeof expMode)}>
              <ToggleGroupItem value="keep">Keep</ToggleGroupItem>
              <ToggleGroupItem value="never">Never</ToggleGroupItem>
              <ToggleGroupItem value="days">From now</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <Field label="Download limit" description={`Leave blank for unlimited (not counted). HEAD and resumed downloads are not counted${share?.max_downloads ? `; downloaded ${share.downloads ?? 0} times` : ''}`}>
            <Input type="number" min={1} step={1} placeholder="Unlimited" value={maxDl} onChange={(e) => setMaxDl(e.target.value)} />
          </Field>
          {!!share?.downloads && (
            <Field label="Reset download count" orientation="horizontal"><Switch checked={reset} onCheckedChange={setReset} /></Field>
          )}
          {expMode === 'days' && <Field label="Days valid"><Input type="number" min={0} step="any" value={days} onChange={(e) => setDays(e.target.value)} /></Field>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
