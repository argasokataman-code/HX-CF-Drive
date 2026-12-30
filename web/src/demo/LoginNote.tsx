// 登录页的演示说明。单独成文件, 正常构建里被整体摇掉
import { Icon } from '../components/Icon';

export const DEMO_TOKEN = 'demo';

/** 登录页说明: 令牌随便填, 已预填 */
export function DemoLoginNote() {
  return (
    <div className="rounded-lg border border-brand/30 bg-brand-soft p-3 text-[12.5px] leading-relaxed">
      <div className="mb-1 flex items-center gap-1.5 font-semibold">
        <Icon name="shield" className="text-brand" /> This is a frontend-only demo
      </div>
      <p className="text-muted-foreground">
        All API calls are simulated in the browser, and data is stored locally in IndexedDB with no backend or Telegram connection. Any token works, and we&apos;ve prefilled <code className="text-foreground">{DEMO_TOKEN}</code> for you.
      </p>
    </div>
  );
}
