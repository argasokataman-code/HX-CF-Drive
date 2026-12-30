// 接口文档: 认证方式, 接口清单 (可复制 curl), Agent 接入入口
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Meta, Page } from '../components/Shell';
import { curlOf, type Endpoint, GROUPS, type Method } from '../docs/endpoints';
import { copyText } from '../lib/clipboard';
import { Badge, Button, Card, toast } from '../ui';

const METHOD_TONE: Record<Method, string> = {
  GET: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  POST: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  PUT: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  PATCH: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  DELETE: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
};
const SCOPE_DOT = { read: 'info', write: 'success', admin: 'warning', stats: 'muted', public: 'success' } as const;

function copy(text: string) {
  void copyText(text).then((ok) => (ok ? toast.success('Copied') : toast.error('Browser does not allow writing to clipboard')));
}

function Code({ children }: { children: string }) {
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap break-all">{children}</pre>
      <Button size="icon-sm" variant="ghost" aria-label="Copy" onClick={() => copy(children)}
        className="absolute top-1.5 right-1.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
        <Icon name="copy" />
      </Button>
    </div>
  );
}

function Row({ e, base }: { e: Endpoint; base: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t first:border-t-0">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-accent/50">
        <span className={`w-14 shrink-0 rounded-md py-0.5 text-center font-mono text-[11px] font-semibold ${METHOD_TONE[e.method]}`}>{e.method}</span>
        <code className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{e.path}</code>
        <span className="hidden min-w-0 shrink truncate text-[12.5px] text-muted-foreground md:block">{e.desc}</span>
        <Badge variant="outline" dot={SCOPE_DOT[e.scope]} className="font-mono">{e.scope}</Badge>
        <Icon name="chevron" className={`size-3.5 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-4 pb-4">
          <p className="text-[13px] text-muted-foreground md:hidden">{e.desc}</p>
          {e.body && (<><div className="font-mono text-[11px] text-muted-foreground">Request body</div><Code>{e.body}</Code></>)}
          {e.resp && (<><div className="font-mono text-[11px] text-muted-foreground">Response</div><Code>{e.resp}</Code></>)}
          <div className="font-mono text-[11px] text-muted-foreground">Example</div>
          <Code>{curlOf(e, base)}</Code>
        </div>
      )}
    </div>
  );
}

export function ApiDocs() {
  const base = location.origin + import.meta.env.BASE_URL.replace(/\/$/, '');
  return (
    <Page
      eyebrow={<span>Admin / <span className="text-foreground">api</span></span>}
      icon="docs"
      title="API Docs"
      meta={<><Meta icon="code">REST</Meta><Meta icon="server">WebDAV</Meta><Meta icon="bolt">Agent</Meta></>}
      right={
        <>
          <Button size="sm" variant="outline" onClick={() => window.open(`${import.meta.env.BASE_URL}llms.txt`, '_blank')}><Icon name="fileText" /><span className="hidden sm:inline">llms.txt</span></Button>
          <Button size="sm" onClick={() => window.open(`${import.meta.env.BASE_URL}skill.md`, '_blank')}><Icon name="bolt" /><span className="hidden sm:inline">Agent Skill</span></Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <section className="grid gap-3 md:grid-cols-3">
          {[
            { icon: 'key' as const, t: 'Authentication', d: 'Authorization: Bearer <token>. WebDAV uses Basic auth with the token as the password. ?token= is not supported; for token-free access use a signed direct link or a share link.' },
            { icon: 'warn' as const, t: 'Errors', d: 'All errors return {"error":"..."}. 429 and 503 include Retry-After; wait as instructed and retry.' },
            { icon: 'server' as const, t: 'WebDAV', d: `${base}/dav/ works with rclone, RaiDrive, Infuse, and OpenList. Single file ≤ 100 MB.` },
          ].map((c) => (
            <Card key={c.t} className="gap-1.5 p-4">
              <div className="flex items-center gap-2 text-sm font-medium"><Icon name={c.icon} className="text-brand" />{c.t}</div>
              <p className="text-[13px] leading-relaxed text-muted-foreground">{c.d}</p>
            </Card>
          ))}
        </section>
        <Card className="gap-2 p-4">
          <div className="flex items-center gap-2 text-sm font-medium"><Icon name="bolt" className="text-brand" />Connect an Agent</div>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Send the message below to your Agent (Claude Code, Codex, Cursor, etc.). It will read the Skill and follow the API docs. Create a restricted token in Admin; do not give it an admin token.
          </p>
          <Code>{`Read ${base}/skill.md and use HX-CF-Drive as described there. BASE=${base} , TOKEN=<your restricted token>`}</Code>
        </Card>
        {GROUPS.map((g) => (
          <Card key={g.id} className="gap-0 overflow-hidden p-0">
            <div className="border-b px-4 py-3">
              <div className="text-sm font-medium">{g.title}</div>
              {g.note && <p className="mt-0.5 text-[13px] text-muted-foreground">{g.note}</p>}
            </div>
            {g.items.map((e) => <Row key={e.method + e.path} e={e} base={base} />)}
          </Card>
        ))}
      </div>
    </Page>
  );
}
