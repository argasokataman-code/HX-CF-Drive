# Telegram 配置

## 1. 账号结构

```
存储小号 (频道所有者, 只做这一件事)
  ├─ 私有频道 A ── Bot1, Bot2, Bot3 (管理员)
  ├─ 私有频道 B ── Bot1, Bot2, Bot3 (管理员)
  └─ 主号 (管理员, 用于日常查看和兜底)
```

- 用一个专门的小号创建频道, 不要用主号, 也不要和签到, 群发之类的号混用。小号被封时主号作为管理员还在, 频道不会丢。
- 只用 Bot API, 不用 MTProto 和 session string。session string 等于整个账号的控制权, 泄露就是丢号。
- 建议 3 到 5 个 Bot, 1 到 3 个频道起步。

## 2. 创建 Bot

1. 在 Telegram 里找 `@BotFather`, 发 `/newbot`, 按提示起名, 拿到 token, 形如 `123456789:AAH...`。
2. 重复 3 到 5 次。
3. 每个 Bot 发一次 `/setjoingroups`, 选 Disable, 防止被别人拉进群。
4. 可选: `/setprivacy` 设 Enable。

## 3. 创建私有频道

1. 用存储小号: 新建频道, 类型选 **私有**, 不要设公开用户名。
2. 频道设置里关闭 "签名" 和 "讨论组"。
3. 频道设置, 管理员, 添加管理员, 搜索 Bot 用户名, 逐个添加, 至少勾选:
   - 发布消息 (Post Messages)
   - 删除消息 (Delete Messages), 不勾也能用, 但回收站清理时消息会留在频道里
4. 把主号也加为管理员。

## 4. 获取频道 ID

频道 ID 形如 `-100` 开头的一串数字。任选一种:

- 在频道里随便发一条消息, 然后访问 `https://api.telegram.org/bot<TOKEN>/getUpdates`, 找 `channel_post.chat.id`。需要先确认这个 Bot 没有设置 webhook。
- 网页版 `web.telegram.org/a/`, 打开频道, 地址栏 `#` 后面的数字, 前面补 `-100` (如果已经是 `-100` 开头就直接用)。

## 5. 接入 HX-CF-Drive

```bash
# 方式一: 部署时写进机密
npx wrangler secret put BOT_TOKENS # 123:AAA,456:BBB,789:CCC

# 方式二: 运行时添加 (会立即校验并报告在各频道的管理员状态)
curl -X POST -H "Authorization: Bearer $ADMIN" -H "Content-Type: application/json" \
  -d '{"token":"123:AAA"}' $BASE/api/v1/admin/bots

# 添加频道
curl -X POST -H "Authorization: Bearer $ADMIN" -H "Content-Type: application/json" \
  -d '{"id":"-1001234567890"}' $BASE/api/v1/admin/channels
```

## 6. 限制与风控 (已在代码里处理)

| 官方限制 | 来源 | 本项目的做法 |
| --- | --- | --- |
| sendDocument 最大 50 MB | Bot API 文档 | 固定 19 MiB 分片 |
| getFile 最大 20 MB | Bot API 文档 | 同上 |
| file_path 至少有效 1 小时 | Bot API 文档 | 缓存 50 分钟 |
| 群组内每分钟不超过 20 条 | Bot FAQ | 不做服务端排队: TG 返回 429 时原样转给客户端, 客户端按 Retry-After 等待, 下次换 Bot |
| 429 带 retry_after | Bot API 文档 | 该 Bot 在当前 isolate 内冷却 retry_after x 1.2, 期间不再选它 |
| file_id 只对拿到它的 Bot 有效 | 实际行为 | 分片记录 bot_id; Bot 失效时用另一个 Bot 转发原消息拿新 file_id |

其他做法:

- 只用 `sendDocument` 并关闭类型识别, 防止被当成图片或视频压缩。
- 分片文件名是随机 blob id, 不带原始文件名, 频道里看不出内容是什么。
- 401/403 视为 Bot 失效, 标记 dead, 每次维护探活, 恢复后自动启用。
- 删除用 `deleteMessages`, 每次最多 100 条, 按频道打包。**Bot 只能删除 48 小时内发出的消息**, 更早的删除会失败: 此时只删 D1 记录, 消息留在频道 (只占 TG 空间, 不占 CF 额度)。想尽量删干净, 把回收站保留天数 `TRASH_DAYS` 调小, 或在回收站里 "彻底删除"。
- 放弃的上传 (传了分片但没提交) 由维护按消息 id 水位清扫: 每轮发一条探针消息记下当前最大 id, 25 小时后 (上传凭证 24 小时过期) 把区间里没被任何文件引用的消息删掉, 探针本身也会被删。**频道必须只给本部署用**, 多个部署共用一个频道时设 `ORPHAN_SWEEP=0`, 否则会删掉别的部署的文件。

## 7. 扩容

- 上传慢或频繁 429: 加频道。写入按 blob id 哈希打散到所有 active 频道, 吞吐线性提升。
- 单个 Bot 被限: 加 Bot, 所有 Bot 都要是每个频道的管理员。
- 频道太满或想冻结: `PATCH /api/v1/admin/channels/:id {"status":"readonly"}`, 只读不写, 已有文件照常读取。

## 8. 出问题时

| 现象 | 处理 |
| --- | --- |
| 添加频道时某个 Bot 显示 `NOT ADMIN` | 回频道把它加为管理员并勾选发布消息 |
| 上传一直 429 | 加 Bot 或频道; 客户端降低并发 (网页端默认 2 路) |
| 某个 Bot 被封 | 不用处理。读取时自动换 Bot 重新绑定; 可以用 `DELETE /api/v1/admin/bots/:id` 下线 |
| 存储小号被封 | 主号仍是管理员, 频道还在。新建小号, 主号把它加为管理员即可 |
| 频道被删除 | 只有这种情况会丢数据。不要把这里当唯一副本, 适用场景和备份建议见 README 的 "适用场景与风险" |

## 9. Bot 重新登录 (token 失效 / 被撤销)

Bot API 没有账号会话可以"重新登录", token 就是 Bot 的凭据。旧 token 被 BotFather `/revoke` 或失效后, 用同一个 Bot 的新 token 重新连接即可, 频道里已有的文件不受影响:

1. 在 Telegram 打开 `@BotFather`, 对原来的 Bot 发 `/token` (token 丢了) 或 `/revoke` 后再 `/token` (怀疑泄露), 拿到新 token。
2. 在后台 `Admin` 页 Bot 列表点该 Bot 的 **Reconnect**, 粘贴新 token; 或调用 API:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN" -H "Content-Type: application/json" \
  -d '{"token":"123:NEW_TOKEN"}' $BASE/api/v1/admin/bots/123/reconnect
```

接口只接受同一个 Bot id 的 token, 成功后会替换 D1 里加密保存的 token、清空 `last_error` 并把状态恢复为 active, 同时重新检查它在各频道的管理员权限。若用 `BOT_TOKENS` 环境变量做兜底, 记得同步更新 Worker secret (`npx wrangler secret put BOT_TOKENS`)；`SIGNING_KEY` 没换时 D1 里的新 token 优先, 环境变量里的旧 token 不会覆盖它。

如果 Bot 被删除或无法找回原账号, 可在 BotFather `/newbot` 建新 Bot, 把它加进各频道为管理员 (勾选发布消息、删除消息), 再用后台 **Add Bot** 添加; 旧 Bot 上传的分片读取时会自动由新 Bot 转发重绑 `file_id`。

## 10. Telegram 扫码登录 (登出后重新登录网页)

网页登录页除了粘贴 `ADMIN_TOKEN` / API 令牌, 还可以点 **Sign in with Telegram** 显示二维码。这里用的是 Bot API 的 deep link + webhook, 不需要 MTProto 或 session string, 也不会拿到 Telegram 账号密码。

流程:

1. 浏览器调用 `POST /api/v1/auth/telegram/start`。Worker 选一个 active 且有用户名的 Bot (`TG_LOGIN_BOT` 可指定 id 或 `@username`, 不设用第一个), 给这个 Bot 设置 webhook `https://<你的域名>/tg/webhook/<botId>`, 返回 `pollId` 和 `https://t.me/<bot>?start=login_<nonce>`; 前端把后者画成二维码。D1 的 `login_requests` 只存 `pollId` 和 `nonce` 的 SHA-256, 二维码 5 分钟过期。
2. 手机相机或 Telegram 扫描二维码, 打开与 Bot 的私聊并点 **Start**; Telegram 把 `/start login_<nonce>` 发给 webhook。
3. webhook 用 `X-Telegram-Bot-Api-Secret-Token` 验证请求来自 Telegram (密钥由 `SIGNING_KEY` 派生), 再检查用户是否有权限:
   - 默认: 必须是某个未停用存储频道的 **creator** (创建者), 用 Bot API `getChatMember` 检查。
   - 可选: 设 `TG_LOGIN_USERS=123456789,987654321` 后只允许这些 Telegram 数字用户 id (不再查频道); 适合频道是别人创建或需要授权其他账号的情况。
4. 浏览器轮询 `POST /api/v1/auth/telegram/poll` 拿到一次性 API 令牌 (`hxd_...`, admin scope), 之后和普通令牌一样放在 `Authorization: Bearer` 里。每次登录在 `tg_sessions` 表插入一行独立会话, 但解析出的主身份固定为 `tg_<Telegram 用户 id>`, 所以收藏、分享和文件归属在重新登录或换设备后仍然不变; 网页和原生 App 可以同时保持登录, 互不顶掉。
5. 客户端登出会调用 `POST /api/v1/auth/logout`, 只删除当前请求对应的 `tg_sessions` 行 (以及迁移前的旧 `tokens` 行, 如果 `token_hash` 相同); 分享链接保留, 该会话令牌立即失效, 其他设备仍然有效。只要该 Telegram 用户还有任一活跃会话, 主身份 `tg_*` 签出的 `/f/` 直链就仍可访问; 最后一个会话登出后失效。静态 `ADMIN_TOKEN` 和后台手动签发的 API 令牌不受影响, 仍在 **Admin > API Tokens** 列表管理。
6. 升级迁移 `0011_tg_sessions.sql` 只新建表并复制旧的 `tg_*` 令牌行, 不删除旧数据; 迁移前已登录的设备继续可用, 登出旧令牌时才同时清理 `tokens` 和 `tg_sessions` 里哈希匹配的行。

注意:

- 一个 Bot 同时只能有一个 webhook。给登录 Bot 设置 webhook 后, 该 Bot 不再适合用 `getUpdates` 读消息; 如果你的 Bot 还接了别的服务, 用 `TG_LOGIN_BOT` 指定一个专用 Bot。
- 改了 `SIGNING_KEY` 会改变 webhook 密钥; 下次打开登录二维码时 `start` 会自动重新 `setWebhook`。
- 如果登录按钮提示 `Telegram login is unavailable`: 先在后台添加一个 active 且有用户名的 Bot, 或设 `TG_LOGIN_BOT`。
- 如果 Telegram 提示 `This Telegram account is not allowed`: 用频道创建者的 Telegram 账号, 或把该账号的数字用户 id 加进 `TG_LOGIN_USERS`。
