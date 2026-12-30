// 登录: 输入管理员令牌或 API 令牌, 存在本地; 或扫码用 Telegram 账号登录
import { useEffect, useMemo, useState } from 'react';
import { renderSVG } from 'uqr';
import { Icon } from '../components/Icon';
import { ThemeToggle } from '../components/Shell';
import { DEMO_TOKEN, DemoLoginNote } from '../demo/LoginNote';
import { api, auth, telegramLogin, type TelegramLoginChallenge } from '../lib/api';
import {
  Backdrop, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, TooltipProvider,
} from '../ui';

export function Login({ onLogin }: { onLogin: () => void }) {
  const [token, setToken] = useState(__DEMO__ ? DEMO_TOKEN : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<TelegramLoginChallenge | null>(null);
  const [qrErr, setQrErr] = useState('');
  const [tgErr, setTgErr] = useState('');
  const [qrBusy, setQrBusy] = useState(false);
  const qrSvg = useMemo(() => (qr ? renderSVG(qr.url, { ecc: 'M', border: 2, pixelSize: 8 }) : ''), [qr]);

  const submit = async () => {
    setBusy(true);
    setErr('');
    auth.set(token.trim());
    try {
      await api('GET', '/fs/list?path=/');
      onLogin();
    } catch (e) {
      auth.clear();
      setErr((e as Error).message === 'unauthorized' ? 'Invalid token' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startTelegram = async () => {
    setQrErr('');
    setTgErr('');
    setQrBusy(true);
    try {
      setQr(await telegramLogin.start());
    } catch (e) {
      if (qr) setQrErr((e as Error).message);
      else setTgErr((e as Error).message);
    } finally {
      setQrBusy(false);
    }
  };

  useEffect(() => {
    if (!qr) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const r = await telegramLogin.poll(qr.pollId);
        if (dead) return;
        if (r.status === 'approved') {
          auth.set(r.token);
          setQr(null);
          onLogin();
          return;
        }
        if (r.status === 'pending') {
          if (Date.now() >= qr.expiresAt) { setQrErr('QR code expired. Generate a new one.'); return; }
          timer = setTimeout(() => { void tick(); }, 1500);
          return;
        }
        setQrErr(r.status === 'consumed' ? 'This QR code was already used. Generate a new one.' : 'QR code expired. Generate a new one.');
      } catch (e) {
        if (!dead) setQrErr((e as Error).message);
      }
    };
    void tick();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
    };
  }, [qr, onLogin]);

  const closeQr = () => {
    setQr(null);
    setQrErr('');
  };

  return (
    <TooltipProvider>
      <div className="relative isolate flex h-full flex-col overflow-hidden bg-background">
        <Backdrop variant="grid" className="-z-10" />
        <header className="flex h-14 items-center gap-2.5 border-b px-5">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="size-7 rounded-md" />
          <span className="text-sm font-semibold">HX-CF-Drive</span>
          <span className="ml-auto"><ThemeToggle /></span>
        </header>
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-sm">
            <p className="mb-3 font-mono text-xs text-muted-foreground">Cloudflare · Telegram Drive</p>
            <h1 className="mb-6 text-4xl font-semibold tracking-tight">Sign in</h1>
            <Card className="gap-4 p-6">
              {__DEMO__ && <DemoLoginNote />}
              <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <Field label="Token" description="Admin token, or an API token issued in Admin" error={err || undefined}>
                  <Input type="password" autoFocus leading={<Icon name="key" />} placeholder="Paste token" value={token} onChange={(e) => setToken(e.target.value)} />
                </Field>
                <Button type="submit" loading={busy} disabled={!token.trim()}>{__DEMO__ ? 'Enter demo' : 'Sign in'}</Button>
              </form>
              {!__DEMO__ && (
                <>
                  <div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-border" />
                    <span className="font-mono text-[10px] uppercase text-muted-foreground">or</span>
                    <div className="h-px flex-1 bg-border" />
                  </div>
                  <Button type="button" variant="outline" loading={qrBusy} onClick={() => void startTelegram()}>
                    <Icon name="plane" /> Sign in with Telegram
                  </Button>
                  {tgErr && <p className="text-xs text-destructive">{tgErr}</p>}
                </>
              )}
            </Card>
          </div>
        </main>
        <Dialog open={!!qr} onOpenChange={(o) => { if (!o) closeQr(); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Log in with Telegram</DialogTitle>
              <DialogDescription>
                Scan this QR code with your phone camera or Telegram, then tap Start in the chat with @{qr?.botUsername}. This page signs in automatically.
              </DialogDescription>
            </DialogHeader>
            {qr && (
              <div className="flex flex-col items-center gap-3">
                <div className="size-56 rounded-xl bg-white p-2 [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
                <p className="text-center text-xs text-muted-foreground">
                  {qrErr ? <span className="text-destructive">{qrErr}</span> : 'Waiting for you to confirm in Telegram…'}
                </p>
                <a className="text-xs font-medium text-brand underline-offset-4 hover:underline" href={qr.url} target="_blank" rel="noreferrer">Open in Telegram</a>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={closeQr}>Cancel</Button>
              <Button type="button" variant="outline" loading={qrBusy} onClick={() => void startTelegram()}><Icon name="refresh" /> New QR code</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
