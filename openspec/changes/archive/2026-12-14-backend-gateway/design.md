# Design

## Context

动机与范围见 proposal.md。与做法相关的事实（均已在探索阶段核实）：

- `@lightfish/server@0.0.25`（npm 最新，与本地源码同版本）导出 `buildHonoApp(config)`，返回 `{ app, close }`；绑端口和注册 SIGINT/SIGTERM 的 `serveApp` 只有独立进程路径 `createHonoApp` 会用。`buildHonoApp` 自带：`/api/{app}/{version}` 解析、method 约束（405）、pg 连接池 + drizzle 注入、`onError` 统一包络（HTTP 恒 200，业务码在 `code`）、优雅关闭的 `close()`。业务 handler 拿 Hono `Context`，开发态（Vite 插件）用同一骨架。
- 该骨架的三个已知限制：CORS 写死 `origin: '*'`；连接池在包内创建且不外露（由 `DATABASE_POOL_MAX`、`PG_CONNECTION_TIMEOUT_MS`、`PG_STATEMENT_TIMEOUT_MS` 环境变量控制）；URL 段用 `split('/')` 解析、无格式校验。
- `packages/registry`（`@lightfish/platform-registry`）导出 `AppEntity`、`typeormOptions`；`apps` 表 `currentVersion` 是 bigint（pg 返回字符串，正好是 URL 版本段），`enabled` boolean。
- 旧网关（`Github_Pro/backend-gateway-hono/src`）的 loader/trace/logger 实现可作为参考，但按 proposal 的修复清单改写。
- frontend-gateway 的约定：环境变量启动校验一次列出、`{ success, data, code }` 包络、HTTP 恒 200、错误码在 `code`。

## Goals / Non-Goals

**Goals:**

- 后端网关在本仓库落地为 `apps/backend-gateway`，行为以 specs 为准。
- `latest` 与停用拦截直查 `apps` 表，去掉 `routers.json` 依赖。
- 沙箱补上执行超时与 `process.env` 收窄，执行器可替换。
- 部署接线完成：compose、Dockerfile 多应用、nginx 示例。

**Non-Goals:**

- worker 线程隔离（已实测可行，作为后续 change）。
- API 鉴权、限流（平台风险清单的独立项）。
- `@lightfish/server` 移入 workspace、构建 external 与沙箱白名单收敛（独立 change）。
- 业务库与注册表分库（沿用共库）。
- 替换 CORS 策略（骨架写死 `origin: '*'`，同域名部署下只是多一个响应头，接受）。

## Decisions

### 1. 骨架：`buildHonoApp`，不做 NestJS 壳

网关 = `createGateway(config)` 组装函数：校验配置 → `buildHonoApp` 得到 `{ app, close }` → 在 `app` 上叠加注册表中间件、dispatch 执行器、健康端点 → 返回给 `main.ts` 去绑端口和挂退出钩子。曾考虑 NestJS 壳（2026-12-11），用户否决：工具链是 Hono 的，多一层 Express 适配没有收益。

骨架三个限制的绕开方式：CORS 接受；池不外露 → 注册表用自己的小池（决策 2）；URL 校验在 dispatch 执行器里自己做（决策 5），骨架的 `split('/')` 结果只作为初始值。

### 2. 注册表：只读 TypeORM + 整表 TTL 缓存

- 复用 `@lightfish/platform-registry` 的 `AppEntity`，建独立只读 `DataSource`：`typeormOptions(url)` 展开后覆盖 `migrationsRun: false`（迁移归 frontend-gateway），`poolSize: 2`、`extra.statement_timeout` 给小值。池不共享是刻意的：`buildHonoApp` 的池不外露，且业务池默认 max 10，注册表 2 个连接足够——进程总连接数约 12。
- 加载语义：`SELECT id, currentVersion FROM apps WHERE enabled = true` 整表进内存 Map（version 保持字符串）。TTL 5 秒，由请求触发惰性刷新；查库失败时若已有旧数据则继续用旧数据并按 TTL 重试，从未成功过则该请求报 5xx 并立即重试；并发刷新合并为一次查询；启动时后台预热。
- 停用拦截（已确认）：每个请求先查这张 Map，不存在或未启用 → `ServerError(..., 404)`；固定版本不校验版本号存在性，交给产物缺失逻辑。代价是进程启动后所有 API 等待首次加载成功，接受。
- 不引入 TypeORM 之外的读法（Drizzle 直查曾是备选），理由：表定义只有一份，后端网关为此多带 `typeorm` 是 extract-registry 时已接受的代价。

### 3. 产物获取：fetcher 接口 + 双实现

`assets` 模块暴露 `fetchManifest(app, version)` / `fetchModule(app, version, file)`，OSS（HTTP GET）与本地目录两个实现，启动时按「`OSS_BASE_URL` 与 `LOCAL_DEV_DIR` 必配其一」选择。缓存策略沿用旧网关并补齐：manifest、模块各一个 LRU（上限见配置表）；并发首查 pending 去重；manifest 缺失做 5 秒负缓存（防随机版本号刷穿回源），负缓存期内的 404 不回源；路由匹配的正则随 manifest 缓存编译一次。

### 4. 沙箱：v1 `node:vm`，执行器接口留位

- 加载沿用旧网关：`vm.createContext` + `vm.Script`（编译超时 30s）、`module.exports` 缓存进 LRU、Proxy console + AsyncLocalStorage 按请求路由业务日志。
- **执行超时的实现**：`node:vm` 的超时只对上下文内同步执行的代码生效，所以 handler 的调用也要放进上下文里跑——在沙箱内预置一个调用器，每次请求用 `runInContext(调用器, { timeout: HANDLER_TIMEOUT_MS })` 触发，同步死循环到点被中断并转为 503。异步挂起（await 永不返回）vm 管不到，外层再套 `Promise.race` 兜底返回 503；挂起的 promise 会滞留，由数据库 `statement_timeout` 等下游超时自然终结。
- `process.env` 收窄：沙箱全局只挂白名单键的副本，默认仅 `NODE_ENV`；不再像旧网关那样透传整个 `process.env`。
- require 白名单沿用旧网关清单（`drizzle-orm` 及子路径、`@lightfish/server`、`@lightfish/server/shared`；内置 `path/crypto/util/stream/buffer`）。它与构建 external 的差异（构建放行 `pg`、沙箱没放行）是已知不一致，留到 server 包收拢时统一，本 change 不动。
- 沙箱加载与执行包在执行器接口后面（`loadModule` / `invokeHandler`），未来换 worker 线程实现时只动这一层。

### 5. dispatch：校验、错误语义与 trace

- appName：`/^[A-Za-z0-9._-]+$/`；version：`latest` 或 `/^\d+$/`；不合法 → `ServerError(..., 400)`。
- 错误映射：业务码原样；未预期错误 → 500 且 message 换成「内部错误 + traceId」，细节只进 trace。
- 保留旧网关的 drizzle `CasingCache` 清理调用（跨版本同名表的列缓存碰撞修复），这是 handler 执行前的必要步骤。
- trace 结构沿用旧网关字段（traceId、app、version、handler、业务码、耗时、业务日志时间轴），输出改造见决策 6。

### 6. 日志：stdout 唯一出口，logger 可注入

去掉 winston 与按天滚动文件（容器场景由外部收集 stdout）。每请求一条 JSON 行（含业务日志数组）。`createGateway` 接受可选 `logger` 注入，默认写 `console`；e2e 用注入的假 logger 断言 trace 内容，不必捕获真实 stdout。

### 7. 配置：手写校验，一次列出全部问题

环境变量（缺必填项或值非法时启动失败，一次列出所有问题）：

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `PORT` | | `3001` | 监听端口 |
| `DATABASE_URL` | 是 | | 注册表与业务共用 |
| `OSS_BASE_URL` | 二选一 | | 产物存储 HTTP 基址 |
| `LOCAL_DEV_DIR` | 二选一 | | 本地产物目录（开发模式） |
| `HANDLER_TIMEOUT_MS` | | `10000` | handler 执行超时 |
| `FETCH_TIMEOUT_MS` | | `10000` | 拉取产物的超时 |
| `MANIFEST_CACHE_MAX` | | `500` | manifest 缓存上限 |
| `MODULE_CACHE_MAX` | | `1000` | 模块缓存上限 |
| `NEGATIVE_CACHE_TTL_MS` | | `5000` | manifest 缺失负缓存时长 |
| `LOG_LEVEL` | | `info` | `error/warn/info/debug` |

两个都不配或都配视为配置错误（避免歧义）。

### 8. 部署接线

- `deploy/docker-compose.yml` 增加 `backend-gateway` 服务：`ARG APP=backend-gateway` 传入同一 Dockerfile，端口 `3001:3001`，`DATABASE_URL` 与 frontend-gateway 指向同一 postgres，healthcheck 用 `/health/ready`。
- `deploy/Dockerfile` 参数化运行阶段：deps 与 build 阶段同时装依赖并构建两个 app（共享层，缓存友好），runtime 阶段按 `ARG APP` 拷对应 `dist` 和 `package.json`。镜像里 backend-gateway 不跑迁移，启动只依赖表已存在。
- `deploy/nginx.conf.example` 启用已注释的 `location /api/` 段。
- 根目录脚本加 `dev:backend`、`build:backend`、`start:backend`、`test:backend`（与现有 frontend 脚本并列；`typecheck` 的 `-r` 已覆盖新包）。

### 9. 测试策略

- 单元（vitest，无外部依赖）：配置校验各分支；注册表用假 DataSource 覆盖 TTL、失败保旧、并发合并、停用拦截；assets 用临时目录覆盖路径约定、负缓存、LRU；执行器覆盖白名单 require、env 收窄、同步死循环超时 503（超时用例把 HANDLER_TIMEOUT_MS 调到毫秒级）；dispatch 用 `app.request()` + fixture 产物目录覆盖包络、404/405/400、Response 透传。
- e2e（真 PostgreSQL + 本地产物 fixture）：建测试库，直接往 `apps` 表插行，覆盖 latest 解析、停用拦截、启用应用历史版本可调、trace 落 logger、health 三端点。
- fixture 产物：`hello.js`（回显参数与 env 可见键）、`method.js`（声明 GET）、`loop.js`（同步死循环）、`boom.js`（抛未预期错误）、`requirex.js`（require 白名单外模块）。

## Risks / Trade-offs

- [handler 调用挪进 vm 上下文后，返回值跨上下文传递] → 同一 V8 isolate 内的上下文对象可直接使用，旧网关已在传 `c` 和结果，行为等价；用例覆盖带嵌套对象的返回。
- [异步挂起 promise 滞留] → 外层 `Promise.race` 只保证响应及时；滞留 promise 靠下游超时（`statement_timeout`）终结，trace 里记录超时事件。
- [进程内两个池（业务 10 + 注册表 2）] → 连接数可控；`extra.statement_timeout` 与业务池一致，避免注册表慢查询。
- [`NEGATIVE_CACHE_TTL_MS` 窗口内刚发布的版本短暂 404] → 默认 5 秒，发布是低频操作，接受；窗口可配置。
- [`@lightfish/server` 锁 `^0.0.25`] → minor 内升级显式跑测试；骨架行为变化出现在 patch 时的风险由 e2e 兜底。
- [冷启动首请求等待注册表加载] → 数据库不可用时 API 全部不可用（固定版本也不可用），这是停用拦截语义的既定代价。
- 权衡：HTTP 恒 200 + 业务码在 `code` 与 frontend-gateway 保持一致，代价是不能用标准 HTTP 语义做编排层重试。
