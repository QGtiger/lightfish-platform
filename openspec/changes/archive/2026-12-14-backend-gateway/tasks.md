# Tasks

## 1. 脚手架与配置

- [x] 1.1 建 `apps/backend-gateway`：`package.json`（依赖 `hono`、`@hono/node-server`、`@lightfish/server@^0.0.25`、`drizzle-orm`、`pg`、`lru-cache`、`@lightfish/platform-registry workspace:*`、`typeorm ^1.1.4`、`reflect-metadata`；开发依赖 `typescript`、`vitest`、`@types/*`；脚本 `dev`（tsx/ts watch）、`build`（tsc）、`start`、`typecheck`、`test`、`test:unit`）、`tsconfig.json`、`vitest.config.mts`；`.env.example` 补 backend-gateway 一节（按 design 的配置表）。验证：`pnpm install` 成功，`ls node_modules/.pnpm | grep '^typeorm@'` 仍只有一行。
- [x] 1.2 写 `src/config/environment.ts` 校验（必填、互斥、默认值，一次列出全部问题）和 `src/main.ts` 骨架（读配置 → `createGateway` → 绑端口 → SIGTERM 时 `close()`）。验证：单测覆盖缺 `DATABASE_URL`、OSS/本地都没配、都配了、默认值填充四种分支，全绿。
- [x] 1.3 根目录 `package.json` 加 `dev:backend`、`build:backend`、`start:backend`、`test:backend` 脚本。验证：`pnpm build:backend` 产物可执行，`pnpm start:backend` 起来后 `/health/live` 返回 200。

## 2. 注册表

- [x] 2.1 写 `src/registry/registry.ts`：只读 DataSource（`typeormOptions` 覆盖 `migrationsRun: false`、`poolSize: 2`、`statement_timeout`）、整表 TTL 5 秒缓存、失败保旧、并发合并、启动预热、`lookup(appName)` 返回当前版本或 undefined。验证：单测用假 DataSource 覆盖 TTL 内不查库、过期重查、查库失败保旧、并发合并一次查询六种情况。
- [x] 2.2 把停用拦截接进执行流程：不存在或未启用 → `code: 404`（latest 和固定版本同规则），固定版本不校验版本存在性。验证：单测断言停用与不存在两种输入下 latest 和固定版本都 404，启用的固定版本放行。

## 3. 产物获取

- [x] 3.1 写 `src/assets/`：fetcher 接口 + OSS（HTTP）与本地目录两实现、manifest/模块两个 LRU、并发 pending 去重、manifest 缓存命中标志、按 manifest 编译一次的路由匹配（静态优先、动态段提取）。验证：单测用临时目录覆盖路径约定、未命中 404、LRU 淘汰、并发首查只读一次文件（计数器断言）、静态优先。
- [x] 3.2 manifest 缺失负缓存：缺失结果缓存 `NEGATIVE_CACHE_TTL_MS`，窗口内不回源。验证：单测断言窗口内第二次查询不触发回源、窗口过期后恢复。

## 4. 沙箱执行器

- [x] 4.1 写 `src/sandbox/`：`node:vm` 加载（编译超时 30s、require 白名单、Proxy console + AsyncLocalStorage）、`loadModule`/`invokeHandler` 执行器接口。验证：单测覆盖白名单内可 require、白名单外抛错、编译产物缓存进 LRU。
- [x] 4.2 `process.env` 收窄：沙箱全局只挂白名单键副本（默认仅 `NODE_ENV`）。验证：单测断言沙箱内读不到 `DATABASE_URL`、能读到 `NODE_ENV`。
- [x] 4.3 执行超时：handler 调用放上下文内跑（`runInContext` + `HANDLER_TIMEOUT_MS`），外层 `Promise.race` 兜底异步挂起；超时转 503。验证：单测用毫秒级超时跑 `loop.js` fixture，断言 503 且进程随后仍能执行其他 handler（异步挂起用例断言响应及时返回）。

## 5. dispatch 与 trace

- [x] 5.1 写 `src/dispatch/`：组装执行流程（校验 400 → 停用拦截 404 → manifest 404/负缓存 → 匹配 404 → 加载 → `CasingCache` 清理 → 执行 → 包络），错误映射（业务码原样、未预期 500 + traceId）、`Response` 透传；`createGateway(config)` 接受 `logger` 注入，每请求一条 JSON trace（含业务 console 时间轴）。验证：单测用 `app.request()` + fixture 产物覆盖成功包络、ServerError 业务码、500 脱敏（响应无内部细节、logger 的 trace 里有）、405、Response 透传、handler console 进 trace 且并发不串扰。
- [x] 5.2 写 fixture 产物目录（`hello.js`、`method.js`、`loop.js`、`boom.js`、`requirex.js`、`env-probe.js` 及 manifest），单测与 e2e 共用。验证：`pnpm test:backend`（当时已完成的用例）全绿。

## 6. 健康端点

- [x] 6.1 写 `src/health/`：`/health/live`（不依赖数据库）、`/health/ready`（数据库连通 + 注册表完成首次加载）、`/health` 汇总 503。验证：单测断言数据库断开时 ready 503、恢复后 200、汇总端点反映 ready 状态。

## 7. 端到端测试

- [x] 7.1 写 `test/backend.e2e-spec.ts`：独立测试库（建库逻辑参照 frontend-gateway 的 `test-database.ts`）、插 `apps` 行 + fixture 产物目录 + 注入假 logger。验证：e2e 覆盖 latest 解析为当前版本、停用后 latest 与固定版本 404、启用应用历史版本可调、三个 health 端点、trace 落 logger。
- [x] 7.2 根目录 `test:backend` 串起单测与 e2e（e2e 前置 `up:postgres` 依赖写进 README）。验证：本地 PostgreSQL 运行时 `pnpm test:backend` 全绿。

## 8. 部署接线

- [x] 8.1 改 `deploy/Dockerfile`：deps/build 阶段带上 backend-gateway 的 `package.json` 并构建两个 app，runtime 阶段按 `ARG APP` 拷对应产物；`EXPOSE`/`WORKDIR`/`CMD` 随 APP 走。验证：`docker build` 分别以 `APP=frontend-gateway` 和 `APP=backend-gateway` 构建，两个镜像都能启动。
- [x] 8.2 改 `deploy/docker-compose.yml`：加 `backend-gateway` 服务（3001、`DATABASE_URL` 同 postgres、healthcheck `/health/ready`、depends_on postgres）。验证：`pnpm up:all` 后两个网关容器都 healthy。
- [x] 8.3 改 `deploy/nginx.conf.example`：启用 `/api/` 转发段（去掉注释并改说明）。验证：文档检查，配置块语法完整。

## 9. 文档

- [x] 9.1 README：目录结构加 backend-gateway、「常用命令」补 `:backend` 系列、新增「后端网关」章节（部署、环境变量表、产物路径约定、`latest` 与停用语义、health）。验证：文档里每个路径逐个 `ls` 存在，环境变量表与代码一致。

## 10. 集成检查

- [x] 10.1 干净状态检查：删全部 `dist` 与 `node_modules`，根目录依次 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm test`、`pnpm test:backend`。验证：四条命令全部成功。
- [x] 10.2 端到端行为核对（容器）：`pnpm up:all` 后对 backend-gateway 依次验证合法请求、非法版本 400、不存在 app 404、发布一个 app 并走 latest、停用后两种请求 404、恢复启用、死循环路由 503 且后续请求正常、frontend-gateway 原有接口不回归。验证：全部符合 specs，两个容器 healthy。

## Workflow follow-up

- 全部任务完成并验收后，用 `/opsx:archive` 归档（四个增量 spec 会合并为首批主 spec）。
- 后续独立 change：`@lightfish/server` 移入 workspace 并收敛构建 external 与沙箱白名单；worker 线程隔离执行器。
