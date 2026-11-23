# ChatReply

## P0 工程验证

当前已接入首批业务：注册登录、独立会话、归档/回收站恢复、普通对话、三条回复建议、复制/选择/标记实际发送。
这是本地开发版本，尚未完成完整 P1/P2，也不能对外生产部署。

```sh
nvm use
corepack enable
pnpm install --frozen-lockfile
pnpm db:migrate
node --env-file=.env.local --import tsx src/worker/main.ts # 单独终端，加载本地密钥
pnpm dev   # 另一个终端，http://127.0.0.1:3000
```

Next.js 自动读取 `.env.local`；Worker 用上述 Node 参数读取。默认数据库
`data/chatreply.sqlite`，可用 `DATABASE_PATH` 覆盖。不要提交数据库或密钥。

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm build
pnpm probe:queue # 需要 Worker 已启动
pnpm exec playwright install chromium
pnpm test:e2e
# 已安装 Chrome 可用 PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e
docker compose up --build -d --wait
docker compose exec worker node dist/scripts/queue-probe.mjs
docker compose down # 保留数据卷，-v 会删除数据
```

`/api/health/live` 检查存活；`/api/health/ready` 需要迁移和最近60秒 Worker
心跳，否则返回503（当前 schema 2）。Docker只绑定本机，生产TLS和完整业务安全属于后续阶段。

真实模型探测：安全设置 `OPENAI_API_KEY`、`OPENAI_MODEL`、可选
`OPENAI_BASE_URL`，再以 `ALLOW_PAID_PROBE=1 pnpm probe:openai` 显式允许计费。
本地配置采用 MiniMax-M3.1-Flash，密钥放在忽略的 `.env.local`（0600）。不打印密钥或供应商原始错误。
2026-11-21 实际探测返回 HTTP 402，真实生成仍受账户额度/权限阻塞，未宣称联调成功。

业务限制：暂未实现账号注销、七天物理清理、画像/记忆、资料上传、完整审计页面。
访问令牌采用可撤销不透明令牌，密码使用 scrypt；与原设计 Argon2/JWT 的差异见业务实施记录。
写接口要求精确 `PUBLIC_ORIGIN` 与同源自定义头。开发端口改变时同步设置 PUBLIC_ORIGIN。

验证边界：SQLite迁移/回滚、跨进程抢占、fencing、编译Worker已有测试；
OpenAI使用本地HTTP合同测试。文件库仅完成合成样本可行性检查，不代表上传/OCR
已实现。本机无Docker CLI，容器构建与持久化需要在Docker环境或CI实跑。
解析依赖存在上游弃用传递依赖，P3开放上传前须做漏洞审计和恶意样本回归。

实施记录：`docs/superpowers/plans/2026-11-21-p0-foundation.md`。

无论是和女生聊天、回复领导消息、不知道怎么开口，还是看不懂对方到底什么意思，ChatReply 都会分析对方的信息，并给出自然、得体、适合当前场景的回复建议。  只要把消息贴进来，就能立刻得到合适的回复。
