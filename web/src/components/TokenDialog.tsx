// 令牌弹框 (#46): 新建后和列表每行的「怎么用」共用。上面是令牌本身 (遮住 / 显示 / 复制), 下面是怎么用。
// 能再次查看的令牌随时可关; 只显示一次的 (没配 TOKEN_ENC_KEY) 沿用 #43 的规矩, 只能点「我已保存」关闭。
import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input } from '../ui';
import { Icon, IconButton } from './Icon';
import { copyWithToast, MASK, TokenUsage } from './TokenUsage';

export interface TokenDialogRequest {
  name: string;
  root: string;
  scopes: string;
  /** 刚建好时的明文 */
  created?: string;
  /** 能再次查看时取明文; 旧令牌 / 没配密钥时没有 */
  reveal?: () => Promise<string>;
}

export function TokenDialog({ req, onClose }: { req: TokenDialogRequest | null; onClose: () => void }) {
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setShown(req?.created ?? null); }, [req]);

  const once = !!req?.created && !req.reveal;
  const legacy = !!req && !req.created && !req.reveal;
  const guard = (e: Event) => { if (once) e.preventDefault(); };
  const toggle = async () => {
    if (shown) { setShown(null); return; }
    if (!req?.reveal) return;
    setBusy(true);
    try { setShown(await req.reveal()); } catch { /* reveal 里已提示 */ } finally { setBusy(false); }
  };
  const value = shown ?? (req?.reveal ? MASK : '');

  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && !once && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl" showCloseButton={!once} onInteractOutside={guard} onEscapeKeyDown={guard}
        onOpenAutoFocus={(e) => { if (!req?.created) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{req?.created ? `Token "${req.name}" created` : `Token "${req?.name ?? ''}"`}</DialogTitle>
          <DialogDescription>Scopes {req?.scopes || 'none'} · Root folder {req?.root}</DialogDescription>
        </DialogHeader>
        {once && (
          <Alert variant="warning">
            <Icon name="key" />
            <AlertTitle>Shown only once</AlertTitle>
            <AlertDescription>This deployment does not have TOKEN_ENC_KEY configured, so the server only stores a hash. You cannot view it again after closing. Copy and save it first.</AlertDescription>
          </Alert>
        )}
        {legacy && (
          <Alert>
            <Icon name="lock" />
            <AlertTitle>Legacy token, cannot be viewed again</AlertTitle>
            <AlertDescription>It was created before the reveal feature existed, so the server only stored a hash. Replace the token in the examples below with the copy you saved; if you cannot find it, delete this token and create a new one.</AlertDescription>
          </Alert>
        )}
        {!legacy && (
          <Field label="Token" description={req?.reveal ? 'You can view it again later in the Admin token list; every view is recorded.' : undefined}>
            <div className="flex gap-2">
              <Input ref={input} readOnly value={value} aria-label="Token" className="font-mono text-xs" onFocus={(e) => shown && e.currentTarget.select()} />
              {req?.reveal && !req.created && <IconButton name={shown ? 'eyeOff' : 'eye'} label={busy ? 'Loading…' : shown ? 'Hide' : 'Show'} onClick={() => void toggle()} />}
              <Button type="button" variant="outline" onClick={() => void copyWithToast(shown ?? req!.reveal!())}><Icon name="copy" />Copy</Button>
            </div>
          </Field>
        )}
        {req && <TokenUsage root={req.root} shown={shown} token={shown ? undefined : req.reveal} />}
        <DialogFooter>
          <Button type="button" onClick={onClose}>{once ? 'I have saved it' : 'Close'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
