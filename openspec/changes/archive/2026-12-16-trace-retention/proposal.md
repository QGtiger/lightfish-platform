# Proposal

## Why

后端网关的全部日志只进 stdout，随 docker 默认 json-file 存放——每次部署重建容器历史即丢失，而「刚部署完排查部署前的问题」恰恰是最常见的场景；生产已上线，这是当前唯一的可观测性缺口。同时现有日志内容有六处已知缺陷：内部错误打三行散在两个流、trace 缺来源（IP/UA/query）与阶段耗时、`X-Trace-Id` 只在 500 响应携带、`LOG_LEVEL` 调高会把 trace 连失败一起静音、业务日志 `logs[]` 无上限（失控 handler 可撑爆单行）、启动行无法识别构建与生效配置。

## What Changes

- **trace 落盘（核心）**：trace 与网关自身日志经 pino 双路输出——stdout 照旧 + 追加写入挂载目录下按天命名的 JSON Lines 文件，按保留天数自动清理旧文件；新环境变量 `TRACE_DIR`（配置即启用）、`TRACE_RETENTION_DAYS`（默认 30）
- **compose 部署加固**：backend-gateway 的 docker json-file 加 `max-size` 上限；bind mount 日志目录；容器时区 `TZ=Asia/Shanghai`（按天切文件的边界）
- **trace 内容增强**：每条 trace 补 `ip` / `ua` / `query`；补各阶段耗时（注册表解析 / manifest / 模块加载 / handler 执行）
- **`X-Trace-Id` 响应头**：所有 `/api/*` 响应（不限 500）携带本次 traceId，调用方凭编号即可精确反馈
- **trace 不受 `LOG_LEVEL` 影响**：日志级别只过滤网关自身的普通消息，trace 行（含失败）始终输出
- **内部错误只发一遍**：去掉 dispatch 里重复的堆栈行；`server-shared` 骨架 `onError` 的 `[API ERROR]` 裸 console 改为注入 logger（发 0.1.1 小版本）；错误堆栈只在 trace 出现一次
- **业务日志封顶**：`logs[]` 上限 200 条、单条消息截断，溢出在 trace 上计数（`logsTruncated`）
- **启动行可识别**：启动时输出构建版本与实际生效的关键配置（存储模式、日志级别、trace 目录）
- **文档**：`.env.example` 与 README 同步新变量与排查用法

明确不做（后续独立 change）：第二步 loader 入库（Postgres `lightfish_trace`）、第三步平台页面、告警、frontend-gateway 的 docker 日志上限、对 nginx 的改动。

## Capabilities

### New Capabilities

（无——全部落在现有能力的 requirement 修改与新增上）

### Modified Capabilities

- `request-tracing`：trace 的产出内容（来源字段、阶段耗时、业务日志封顶）、去向（stdout 之外新增按天落盘与保留清理）、对外可见性（全响应 `X-Trace-Id`）、与 `LOG_LEVEL` 的关系（trace 不被静音）、内部错误的重复输出收敛为 trace 一份；新增网关自身日志结构化与启动行可识别的要求

## Impact

- `apps/backend-gateway`：`trace/logger.ts`（pino 实现 + `trace()` 方法）、`trace/trace.ts`（字段扩展）、`config/environment.ts`（两个新变量）、`dispatch/dispatch.ts`（阶段耗时、来源字段、响应头、去重）、`sandbox/console.ts`（封顶截断）、`main.ts`（启动行）、`package.json`（+`pino` `pino-roll`）
- `packages/server-shared`：`honoServer.ts` 增加可选 logger 注入（`onError` 不再裸 console），发 **0.1.1**；`@lightfish/server` 因 `^0.1.0` 语义化版本范围自动兼容，无需发版
- `deploy/docker-compose.yml`：backend-gateway 服务的 `logging` 上限、logs 卷挂载、`TZ`、`TRACE_DIR` 透传
- `.env.example` / `README.md`：新变量与 `jq` 排查示例
- **发布**：server-shared 0.1.1 需用户终端 OTP 发布（沿用既定流程）
- **ECS 部署**：宿主机需预建 logs 目录并授权容器内 `node` 用户（uid 1000）可写，随后重建 backend 容器
- 不受影响：frontend-gateway、租户应用产物（沙箱运行时引用网关进程内的 server-shared，无需重新构建上传）、nginx、数据库
