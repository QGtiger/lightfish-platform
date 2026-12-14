# Proposal

## Why

平台规划的第二步：把旧仓库 `backend-gateway-hono`（约 1200 行，Hono + `node:vm`）重写为本仓库的 `apps/backend-gateway`。旧实现能用，但有明确短板：`latest` 依赖前端网关已废弃的 `routers.json` 通知链路、handler 执行无超时、沙箱拿到整个 `process.env`（含数据库密码）、URL 解析不校验、错误码语义混乱（路由不存在返回 500）、日志落盘用 winston 与本仓库约定不一致。同时新版 frontend-gateway 已把 `apps` 表作为唯一配置源，`latest` 可以直接查库，正好趁重写换掉旧链路。

## What Changes

- 新增应用 `apps/backend-gateway`（Hono，端口 3001）：`/api/{appName}/{version}/*` 统一入口，从 OSS 或本地目录热加载各版本的 manifest 与路由代码，`node:vm` 沙箱执行，统一 `{ success, data, code }` 包络。
- `latest` 与「停用拦截」都查 `apps` 表：通过 `@lightfish/platform-registry` 的实体建立只读连接，整表缓存；app 不存在或 `enabled = false` 时，`latest` 和固定版本请求都返回 `code: 404`（2026-12-14 已确认拦截）。
- 沙箱沿用 `node:vm` + require 白名单，但收敛为独立的执行器接口，并补上：handler 执行超时（默认 10s，超时返回 `code: 503`）、`process.env` 收窄为白名单键。worker 线程隔离作为后续演进，不在本 change。
- 相比旧网关的修复：appName/version 格式校验、manifest 负缓存、路由正则按 manifest 只编译一次、路由不存在返回 `code: 404`、内部错误细节不回给调用方（只给 traceId）、日志只走 stdout（每请求一条 JSON，含业务 console 捕获）。
- 部署接线：`deploy/docker-compose.yml` 增加 backend-gateway 服务（复用现有 PostgreSQL），`deploy/Dockerfile` 支持构建多个应用，`deploy/nginx.conf.example` 启用 `/api/` 转发段。
- README 与根目录脚本补 backend-gateway 的用法。

没有 **BREAKING** 变更：这是新增服务，frontend-gateway 的行为与数据库结构都不变；业务代码（各 app 的 `server/` 产物）和开发态约定不用改，`@lightfish/server` 沿用 npm `^0.0.25`。

## Capabilities

### New Capabilities

- `api-dispatch`: `/api/*` 入口的对外契约——租户协议、版本解析、停用拦截、路由匹配、方法约束、响应与错误包络。
- `dynamic-execution`: 代码产物（manifest + 路由模块）的获取与缓存、沙箱执行约束、执行超时、注入给 handler 的上下文。
- `request-tracing`: 每请求的结构化 trace、业务 console 捕获、内部错误脱敏。
- `gateway-health`: 存活与就绪探针，供 compose healthcheck 和人工排障。

### Modified Capabilities

无。（frontend-gateway 没有已归档的主 spec，本 change 不涉及它的需求。）

## Impact

- **新增代码**：`apps/backend-gateway/`（config、registry、assets、sandbox、dispatch、health、main/app）及单元、端到端测试。
- **依赖**：`hono`、`@hono/node-server`、`@lightfish/server@^0.0.25`、`drizzle-orm`、`pg`、`lru-cache`、`@lightfish/platform-registry`（workspace）、`typeorm`、`reflect-metadata`；开发依赖 `vitest`、`typescript`、`@types/*`。锁文件更新。
- **部署**：`deploy/docker-compose.yml`、`deploy/Dockerfile`、`deploy/nginx.conf.example`；环境变量新增 backend-gateway 一组（`PORT`、`DATABASE_URL`、`OSS_BASE_URL` 或 `LOCAL_DEV_DIR`、超时与缓存上限、`LOG_LEVEL`）。
- **构建**：根目录 `package.json` 增加 backend 系列脚本；`typecheck` 已覆盖全仓库无需改。
- **数据库**：只读使用 `apps` 表，不建表、不迁移。业务库与注册表共用一个 PostgreSQL（与现状一致），后续按需再拆。
- **不涉及**：frontend-gateway 代码、`packages/registry` 的表结构、业务 app 的产物格式、`@lightfish/server` 包（它放进 workspace 是之后的独立 change）。
