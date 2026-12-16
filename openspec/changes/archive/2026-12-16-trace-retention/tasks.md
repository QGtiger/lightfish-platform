# Tasks

## 1. server-shared：骨架日志注入（0.1.1 前置）

- [x] 1.1 `buildHonoApp` 增加可选 `logger?: { info, warn, error }` 参数：`onError`、连接池错误、启动探测、连接建立/关闭消息改走 logger 且只输出 `err.message`（不传堆栈对象）；未注入时保持 `console.*` 现状。单测：假 logger 断言错误走 logger、无裸 console、消息不含堆栈。验证：`pnpm --filter @lightfish/server-shared test` 绿
- [x] 1.2 `packages/server-shared` 版本升至 `0.1.1` 并构建。验证：`pnpm build:shared` 成功，dist 无凭据泄漏（沿用发布前 grep 检查惯例）

## 2. backend-gateway：落盘底座

- [x] 2.1 `apps/backend-gateway` 增加 `pino`、`pino-roll` 依赖。验证：`pnpm install` 成功、typecheck 通过
- [x] 2.2 `environment.ts` 新增可选 `TRACE_DIR`、`TRACE_RETENTION_DAYS`（默认 30，正整数校验，失败列入 problems）。单测：缺省/合法/非法三态。验证：`environment.spec.ts` 绿
- [x] 2.3 `trace/logger.ts` 重写为 pino 实现：`multistream`（stdout + `TRACE_DIR` 配置时的 pino-roll 按天文件流，同步 SonicBoom，不用 transport）；`Logger` 接口加 `event(record)`（恒写、对象摊平），普通字符串方法在 adapter 内按 `LEVEL_WEIGHT` 门控；未配置 `TRACE_DIR` 时仅 stdout 单路。单测：临时目录断言文件按天命名、行为一行一事件 JSON、`event()` 在 `LOG_LEVEL=error` 下仍写出。验证：logger 相关单测绿
- [x] 2.4 自写保留 sweeper：扫描 `TRACE_DIR`、解析文件名日期、`unlink` 超过保留天数的文件；`now()` 与 fs 注入。单测：临时目录造新旧行文件断言只删过期。验证：单测绿
- [x] 2.5 `main.ts` 优雅停机时关闭文件流（flush 后退出）。验证：本地 `TRACE_DIR=/tmp/trace-test pnpm dev:backend` 启动→SIGTERM→无丢行、进程干净退出

## 3. trace 内容增强

- [x] 3.1 `trace/trace.ts` 的 `RequestTrace` 增加可选 `ip` / `ua` / `query` / `stages` / `logsTruncated` 字段。验证：typecheck 通过
- [x] 3.2 `dispatch.ts` 在注册表解析、manifest 获取、模块加载、handler 执行四处打点，写入 `stages`（未到达阶段缺省）。单测：正常请求断言 stages 字段齐全且数值 ≥0。验证：dispatch.spec 绿
- [x] 3.3 `dispatch.ts` 解析来源字段：`X-Forwarded-For` 首段 → `X-Real-IP` → 空；`User-Agent` 截断 200 字符；`query` 取 URL search（去 `?`）。单测：带头/不带头两种请求断言字段。验证：dispatch.spec 绿
- [x] 3.4 `sandbox/console.ts` 收集点封顶：单请求 200 条上限、单条消息截断 2000 字符（尾部标记），溢出计数传给 trace。单测：fixtures 加失控日志路由（循环打印超限），断言 trace 完整、封顶、`logsTruncated` 可见。验证：dispatch.spec / e2e 绿

## 4. X-Trace-Id 与错误去重

- [x] 4.1 `dispatch.ts` 生成 traceId 后即 `c.header('X-Trace-Id', traceId)`；handler 返回原生 `Response` 时重包装并追加该头。单测：正常 JSON 路径、500 路径（app.request）断言响应头与 trace 一致；流式 fixture 断言头与流体完好。验证：dispatch.spec / e2e 绿
- [x] 4.2 删除 `dispatch.ts` 中 `logger.error(`[${traceId}] ${errorDetail}`)` 重复堆栈行；`dispatch.spec` 更新断言：堆栈只出现在 trace，进程错误日志无第二份拷贝。验证：dispatch.spec 绿（含既有「内部错误脱敏」用例改造）

## 5. 启动行

- [x] 5.1 `main.ts` 经 `logger.event()` 输出启动记录：`version`（读 package.json）、`storage`、`logLevel`、`traceDir`。单测或本地验证：启动 stdout 一行 JSON 含上述字段。验证：本地启动观察

## 6. 部署配置与文档

- [x] 6.1 `deploy/docker-compose.yml` backend-gateway 服务：`logging` json-file `max-size: 10m` / `max-file: 3`；volumes 增 `../logs/backend-gateway:/app/logs`；environment 增 `TZ=Asia/Shanghai`、`TRACE_DIR: ${TRACE_DIR:-/app/logs}`、`TRACE_RETENTION_DAYS: ${TRACE_RETENTION_DAYS:-30}`。验证：`docker compose --env-file .env -f deploy/docker-compose.yml config` 解析正确
- [x] 6.2 `.env.example` 补两个新变量说明；`README.md` 后端网关段补环境变量表条目与「日志排查」小节（`grep <traceId> logs/... | jq` 示例）。验证：文档命令可照抄执行

## 7. 集成验证

- [x] 7.1 e2e 扩展：注入临时 `TRACE_DIR`，断言文件行与 stdout trace 一致、失败请求同样落盘。验证：`pnpm test:backend`（单元 + e2e）全绿
- [x] 7.2 本地容器冒烟（fixtures 模式）：请求 probe 路由 → 容器内 `/app/logs` 当天文件有行、`curl -si` 可见 `X-Trace-Id`、`docker logs` 无裸文本行、`docker inspect` 显示 logging 上限。验证：冒烟清单逐项过

## 8. npm 发布（用户操作，OTP）

- [x] 8.1 用户在自己终端执行 `pnpm publish --filter @lightfish/server-shared --otp=<code>`（0.1.1）。验证：`npm view @lightfish/server-shared version` 返回 0.1.1；网关镜像重建后骨架日志走注入 logger

## 9. ECS 上线

- [x] 9.1 `git push ecs main` → ECS `git pull`；宿主机 `mkdir -p logs/backend-gateway && chown 1000:1000 logs/backend-gateway`。验证：目录属主 uid 1000
- [x] 9.2 `dc.sh` 重建 backend-gateway。验证：容器 healthy；`docker exec backend-gateway node -e "console.log(new Date().toString())"` 显示 GMT+0800（busybox 的 date 不认 TZ env）；`ls /app/logs` 有当天文件；真实请求后文件有 trace 行且含 `X-Trace-Id` 响应头；`docker inspect backend-gateway` 的 `LogConfig` 显示 max-size 10m。附注：服务器上 dc.sh 已被用户删除（避免 clone 内未跟踪文件），改用内联命令 `docker compose -f <绝对路径>/deploy/docker-compose.yml --env-file <绝对路径>/.env up -d --build backend-gateway`；镜像加速源 docker.1ms.run 再度 429 限流且 node:22-alpine 已被清理，ECS `.env` 的 BASE_IMAGE 已改为 `docker.m.daocloud.io/library/node:22-alpine`（备用源拉取成功）
- [ ] 9.3 上线后观察 24 小时：磁盘占用、跨天轮转出第二天文件、过期清理不误删。验证：次日检查文件数与磁盘

## Workflow follow-up

- 全部任务完成、用户确认后 `/opsx:archive trace-retention`（同步 delta 进主 spec `request-tracing`），随后提交 main 并 push ecs。
- 前端网关的 docker 日志上限、第二步 loader 入库，作为后续独立 change。
