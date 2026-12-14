# Tasks

## 0. 凭据轮换（前置，使用者手动；第 6 组发布前必须完成）

- [x] 0.1 轮换数据库密码：在 `39.106.133.129` 的 PostgreSQL 上执行 `ALTER USER lightfish WITH PASSWORD '<新密码>';`，并同步更新仍在用旧密码的合法连接方（服务端 compose、你自己的 app `.env`）。验证：用旧密码连接失败，用新密码成功。
- [ ] 0.2 收回 54329 公网端口 —— 使用者决定保留端口（后续客户端直连），已知情接受残余风险。补偿措施建议：安全组按源 IP 白名单、或更换强密码（当前新密码偏弱，2026-12-14 提醒过）。验证方式保留备用：从公网 `nc -zv 39.106.133.129 54329` 不再连通。

## 1. 移入与拆包

- [x] 1.1 建 `packages/server-shared`：把现包 `src/shared/`（honoServer / serve / createHonoApp / errors / types）拆入，新增 `src/contract.ts`（`BUILD_EXTERNALS` / `SANDBOX_MODULES` / `ALLOWED_BUILTINS` / `SANDBOX_REQUIRE_MAP`，含 pg 两边不同的注释）；`package.json`（`@lightfish/server-shared` 0.1.0，依赖 hono、@hono/node-server，peer drizzle-orm ^0.45.2、pg ^8.20.0，tsup CJS，prepublishOnly 构建）、tsup / tsconfig。验证：`pnpm install` 后 `pnpm --filter @lightfish/server-shared build` 与 typecheck 通过，`dist/index.js` 可 require。
- [x] 1.2 迁入 `packages/server`：把 `lightfish/server` 其余源码（cli / commands / plugin / api / skills / common / types）用 `git mv` 等价方式迁入（源仓库删除），`src/shared/` 改为转发层（re-export `@lightfish/server-shared`），`package.json`（0.0.26，依赖加 `@lightfish/server-shared: ^0.1.0`，peer 保持，tsup 入口不变）；内部 `from '../shared'` 的相对引用改为包内路径调整。验证：`pnpm --filter @lightfish/server build` 通过，`node -e "require('@lightfish/server/shared').buildHonoApp"`（在 packages/server 内）可用。
- [x] 1.3 workspace 与仓库接线：`pnpm-workspace.yaml` 已有 `packages/*` 无需改；根 `package.json` 无需为工具链加脚本（它的构建走自己的 prepublishOnly）；`.dockerignore` 确认覆盖 `packages/server`。验证：`pnpm -r exec pwd` 列出三个包 + 两个 app；`ls node_modules/.pnpm | grep -c '^drizzle-orm@'` 为 1、`'^pg@'` 为 1。

## 2. 凭据清除与严格解析

- [x] 2.1 重写 `resolveDatabaseUrl(config)`：配置文件 `databaseUrl` > `process.env.DATABASE_URL` > 抛错（消息说明两种配置方式，不含示例地址）；`defineConfig` 改用它；删除 `getDatabaseUrl`。验证：单测三条分支（config 优先 / env / 报错消息不含 `postgres://`）。
- [x] 2.2 全仓凭据清查：对 `packages/server`（含 SKILL.md、init 模板）与 `packages/server-shared` 执行连接串特征检查（`postgres://`、IP、密码片段）。验证：无匹配；`dist/` 构建后同样无匹配（对应 server-toolchain 的场景）。

## 3. 骨架三缺口（三条消费路径一起过）

- [x] 3.1 CORS 参数化：`BuildAppConfig` 增加 `cors?: { origin?: string }`，默认 `'*'`（三路径现行为不变）。验证：单测断言默认与自定义 origin 的响应头。
- [x] 3.2 连接池外露：`BuiltApp` 增加 `pool`（Pool | null）。验证：单测断言配置了 databaseUrl 时 pool 存在、未配置时为 null。本 change 不改网关 health 行为。
- [x] 3.3 `/api` 解析校验：骨架内对 appName / version 应用正则（与网关一致），不合法抛 `ServerError(..., 400)`。验证：`app.request('/api/bad$name/latest/x')` 返回 code 400；Vite 插件与 CLI dev 用 fixture app 冒烟（起 dev、curl 一个路由、改路由文件 HMR 生效）。

## 4. 契约清单接线

- [x] 4.1 工具链侧：`build.ts` 的 `EXTERNAL_PACKAGES` 改为由 `BUILD_EXTERNALS` 展开子路径模式生成。验证：构建一个含 drizzle 的 fixture app，产物中 `drizzle-orm` 为裸 require（external 生效）。
- [x] 4.2 网关侧：`apps/backend-gateway` 依赖从 `@lightfish/server@^0.0.25` 换成 `@lightfish/server-shared: workspace:*`；沙箱执行器的 `EXTERNAL_MODULES` / `ALLOWED_BUILTINS` 改引 `SANDBOX_MODULES` / `ALLOWED_BUILTINS`，命中 `SANDBOX_REQUIRE_MAP` 的 ID 返回宿主 `require('@lightfish/server-shared')`；现有单测中 ServerError 断言不受影响（同一实现）。验证：`pnpm test:backend` 全绿；`ls apps/backend-gateway/node_modules/@lightfish/` 只有 `platform-registry` 与 `server-shared`。
- [x] 4.3 租户产物 require 盘点：对现有 app 的构建产物 grep `@lightfish/server`，确认运行时引用只有根路径（类型导入，已擦除）与 `/shared`。验证：盘点结果写进提交说明；发现其他子路径引用则补映射并更新此任务。

## 5. 网关 OSS 403

- [x] 5.1 `assets/oss.ts`：403 抛 `StorageAccessDeniedError`（消息含 URL 与权限/签名提示）；`AssetStore` 维持「负缓存只挂 ManifestNotFoundError」。验证：单测（mock fetch 返回 403）断言错误类型、不进负缓存、重复请求仍回源。

## 6. 发布

- [x] 6.1 发布前检查：旧凭据已失效（2026-12-14 实测旧密码认证失败、新密码连接成功）；端口保留为使用者决定，残余风险已知情。
- [x] 6.2 发布物凭据检查：对两个包的 `dist/` 与随包文件执行 2.2 的特征检查。验证：无匹配；有匹配则停止发布。
- [ ] 6.3 发布：`pnpm publish --filter @lightfish/server-shared`（0.1.0 首发），随后 `pnpm publish --filter @lightfish/server`（0.0.26，依赖 `^0.1.0`）；npm 账号操作由使用者执行或提供登录态。验证：`npm view @lightfish/server-shared version`、`npm view @lightfish/server version` 与预期一致；安装 `@lightfish/server@0.0.26` 复查 dist 无连接串。
- [x] 6.4 SKILL.md 路由约定补流式说明：handler 需尽早 `return new Response(stream)`；await 到流结束的写法会撞 handler 执行超时（10 秒 → 503）。验证：SKILL.md 含该条目，随包分发路径正确。

## 7. 集成检查

- [x] 7.1 仓库全量：干净安装后 `pnpm typecheck`、`pnpm test`、`pnpm test:backend` 全绿。验证：三条命令成功。
- [x] 7.2 网关镜像与依赖树：重建 backend-gateway 镜像并启动，`/health` 就绪；容器内 `ls node_modules/.pnpm` 不含 esbuild / drizzle-kit / tsx（工具链退出运行时）；镜像体积与 change 开始前对比，记录数值。验证：健康检查 200、依赖树断言通过、体积数值写进提交说明。
- [x] 7.3 端到端行为核对（容器，复用后端网关验证手法）：latest 解析、停用 404、白名单拒绝消息、SSE/流式路由正常、403 场景（停掉文件服务器模拟连接失败 + 用带鉴权的 mock 验 403 消息）。验证：全部符合 specs。

## Workflow follow-up

- 全部任务完成并验收后，用 `/opsx:archive` 归档（`server-toolchain` 建新主 spec，`dynamic-execution` 增量合并进既有主 spec）。
- 发布后给受影响的 app 仓库升级 `@lightfish/server@^0.0.26` 并补 `.env`；`lightfish/server` 从外部仓库删除（其历史由该仓库自行归档）。
