# Design

## Context

网关当前只有一个 30 行的 `createConsoleLogger`（`trace/logger.ts`）：全部日志（trace 行 + 网关自身消息）走 `console.*` 到 stdout。`Logger` 接口（error/warn/info/debug，收字符串）已在所有模块注入、测试用假实现——这是本次改造的唯一接缝。产出侧的另一半（trace 收集、脱敏、ALS 业务日志路由）已在位且质量良好，本设计只动「写出去」与「写什么」。

约束：生产 ECS 为 2核2G（实测可用内存约 1.3G），不允许新增容器或常驻线程；量级为每天几百条以内；`request-tracing` 主 spec 要求 stdout 行为保持（tee，不是迁移）。

## Goals / Non-Goals

**Goals:**

- trace 与网关消息双路输出：stdout 不变 + 按天文件落盘，带保留清理
- 单进程内完成全部工作：无新容器、无网络调用、无 worker 线程
- 文件格式一步到位服务于将来的入库 loader：JSON Lines、一行一事件、trace 字段摊平
- 所有新增行为默认可关（`TRACE_DIR` 未配置即回到现状），测试与本地开发零负担

**Non-Goals:**

- 不做入库（loader / Postgres）、页面、告警——第二、三步独立 change
- 不改 frontend-gateway、nginx、租户产物
- 不做日志轮转的压缩归档（量级不需要）
- 不追求多进程/集群下的日志一致性（单容器部署）

## Decisions

### 1. 落盘实现：pino + pino-roll（用户选定）

`pnpm add pino pino-roll`。`createConsoleLogger` 换成 pino 实现：`pino.multistream` 双路——stdout 流 + `pino-roll` 按天文件流（同步模式 `sync: false` 的 SonicBoom，**不用** `transport` 选项，它起 worker 线程，2核2G 上没有必要）。

替代方案：自己写约 100 行 sink（我最初推荐）——被否：用户偏好久经考验的轮转代码，且适配 delta 实测只有 5 处小块（见下）。

### 2. 级别门控上移到 adapter，接口加一个 `event(record)` 方法

现有 `Logger` 接口收字符串；pino 要的是对象。若把 `JSON.stringify(trace)` 直接喂 pino，会得到「JSON 里的 JSON」（`msg` 字段转义一层），文件难看且 loader 要解两层。因此：

- `Logger` 接口新增 `event(record: object): void` —— pino 摊平对象字段到顶层；`writeTrace` 改调 `logger.event(trace)`，启动行也走它
- `event()` **恒写**（不受 `LOG_LEVEL` 影响）：trace（含失败）与启动记录是结构化事实，静音它们正是本次要修的缺陷
- 普通 `error/warn/info/debug` 字符串消息的门控移入 adapter（沿用 `LEVEL_WEIGHT` 比较），pino 实例本身固定最低级别
- 两个测试假 logger 各加一个空 `event()`——全部改动面

替代：multistream 按 stream 设级别——无法区分「trace 类恒写、普通消息门控」两类，故门控放在 adapter 一处。

### 3. `TRACE_DIR` 配置即启用，默认关闭

`environment.ts` 新增两个可选变量：`TRACE_DIR`（配置了才建文件流）、`TRACE_RETENTION_DAYS`（默认 30，正整数校验）。compose 注入 `TRACE_DIR=/app/logs` + bind mount `../logs/backend-gateway:/app/logs`。

替代：默认开启固定目录——本地 `pnpm dev:backend`、单元测试会意外写文件，e2e 需要额外隔离；opt-in 让「未配置 = 现状」成为 spec 场景。

### 4. 按天切与保留清理分工：pino-roll 管切，自写 sweeper 管删

- 文件名 `{TRACE_DIR}/backend-YYYY-MM-DD.log`；容器注入 `TZ=Asia/Shanghai`，「一天」按北京时间切（命名可读，loader 将来按文件名即可定位日期段）
- 保留清理不依赖 pino-roll 的 `limit`（语义是文件数不是天数）：自写一个小 sweeper——每次轮转时（或每日定时）扫描目录、解析文件名日期、`unlink` 超期文件。约 30 行，注入 `now()` 与 fs 即可单测；这是本设计唯一自己写的轮转相关逻辑
- pino-roll 的按天轮转本身信任库，不做单测

### 5. 挂载目录权限是部署动作，不是代码

docker 自动创建的 bind mount 源目录属主为 root，容器内进程是 `node`（uid 1000）→ 直接写会 EACCES。ECS 部署任务显式 `mkdir -p logs/backend-gateway && chown 1000:1000`。写失败时网关不 crash：文件流错误只记 stdout，请求路径不受影响。

### 6. `X-Trace-Id`：dispatch 设置 + 原生 Response 重包装

- dispatch 生成 traceId 后立即 `c.header('X-Trace-Id', traceId)`——骨架 `toResponse` 的 `c.json` 路径、`onError` 路径、`notFound` 路径都会带上 context 头（Hono 的 c.json 合并 context headers）
- handler 返回原生 `Response`（流式）时，dispatch 重包装：`new Response(result.body, { status, headers: 追加 X-Trace-Id })`
- 替代：骨架 `onResponse` 钩子统一注入——需要跨层传 traceId（ALS 或扩展 `BuildAppConfig`），骨架改动更大且 Vite/CLI 路径没有 traceId；dispatch 内做只服务本需求

### 7. 来源字段解析顺序与信任边界

`ip` = `X-Forwarded-For` 首段 → 回落 `X-Real-IP` → 回落空；`ua` = `User-Agent` 截断 200 字符；`query` = URL search 去掉 `?`。nginx 已配 `proxy_set_header X-Real-IP / X-Forwarded-For`（deploy/nginx.conf.example）。直连网关（绕过 nginx）时首段可被客户端伪造——观测用途可接受，设计上明确不据此做安全判断。

### 8. 阶段耗时：`stages` 可选对象

dispatch 在现有 8 步流程的 2/3/5/8 步前后取 `Date.now()` 差值（与现有 `durationMs` 同一时钟，保持一致），`RequestTrace` 增加 `stages?: { registryMs?, manifestMs?, moduleMs?, execMs? }`——未到达的阶段缺省。`Date.now()` 而非 `performance.now()`：毫秒精度足够，且与既有字段同源可比。

### 9. 业务日志封顶在收集点做

`sandbox/console.ts` 的 push 处：常量上限 200 条、单条消息 `safeStringify` 后截断 2000 字符（尾部 `…(truncated)`）。达到上限后 proxy 丢弃后续 push 并计数，dispatch 在 trace 上加 `logsTruncated?: number`。放收集点而非 dispatch：入口单一，并发安全逻辑不用动。

### 10. 错误去重：两处修改，骨架注入 logger（0.1.1）

- `dispatch.ts` 删掉 `logger.error(`[${traceId}] ${errorDetail}`)`——堆栈已恒写进 trace，该行是纯重复
- `server-shared` 的 `buildHonoApp` 增加可选参数 `logger?: { info, warn, error }`（收字符串）：`onError`、池错误、启动探测、连接建立/关闭消息全部改走它，且只输出 `err.message` 不传堆栈对象；未注入时保持 `console.*` 现状（Vite 插件与 CLI dev 路径零影响）
- 网关传入自己的 logger → `[API ERROR]` 裸文本消失，文件里全部行都是 JSON（普通消息进 `msg` 字段，trace/启动行摊平——两种形态均为一行一事件）
- 发布 `server-shared@0.1.1`；`@lightfish/server` 的 `^0.1.0` 范围自动兼容，无需发版

### 11. 启动行

`main.ts` 读 `apps/backend-gateway/package.json` 的 `version`，`logger.event({ msg: 'backend-gateway started', version, storage: config.storage.kind, logLevel, traceDir })`。历史日志从此可对应到产生它的构建。

## Risks / Trade-offs

- [pino-roll 的天边界依赖 TZ 生效] → 部署任务里 `docker exec backend-gateway date` 验证时区；文件名即日期，错位可肉眼发现
- [磁盘写满导致 append 失败] → 文件流错误只记 stdout 不 crash；stdout 侧还有 json-file `max-size` 兜底；15G 余量下风险极低
- [流式响应重包装改变响应语义] → e2e 已有 `/stream` fixture，测试断言流式路径头与体完好
- [`logs[]` 封顶丢业务日志] → `logsTruncated` 计数显式可见；上限 200 条对当前业务量远超需要
- [XFF 可伪造] → 仅观测用途，不做访问控制依据
- [server-shared 发版卡在 OTP] → 任务标为用户操作，发布前其余改动可先合入（骨架旧行为是 console 回落，网关不注参时一切照旧）
- [两个 npm 小依赖进入生产镜像] → pino + pino-roll 合计约 1MB 级；镜像 233MB 基数下可忽略

## Migration Plan

部署顺序（ECS）：`git pull` → 宿主机 `mkdir -p logs/backend-gateway && chown 1000:1000` → `.env` 无必改项（默认值即可）→ `dc.sh` 重建 backend-gateway → 验证：发起一次请求后 `curl -si` 看 `X-Trace-Id`、`docker exec backend-gateway ls /app/logs` 见当天文件、`docker inspect` 确认 logging 上限。本地先行：`pnpm test:backend` 全绿 + 本地容器 fixtures 模式冒烟。

回滚：落盘与响应头均为增量行为——`.env` 清空 `TRACE_DIR` 并重建容器即回到现状；`X-Trace-Id` 头对调用方无破坏（新增头）。无数据库迁移、无数据回填。

## Open Questions

（无——pino 选型、保留期默认 30 天、北京时区切日均已在前置讨论中与用户确认或作为假设记录在案。）
