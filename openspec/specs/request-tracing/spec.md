# request-tracing Specification

## Purpose

定义后端网关的可观测性行为：每个 API 请求产生什么记录、业务代码的 console 输出去向、内部错误的细节如何保管。目标是在多应用单进程的架构下，任何一条请求都能凭 trace 标识查到底，同时不把内部信息泄露给调用方。

## Requirements

### Requirement: 每请求一条 trace 记录

每个进入执行流程的 API 请求产生一条结构化（JSON）记录：进程 stdout 一条，配置了落盘目录时同时追加写入落盘文件。记录至少包含：trace 标识、appName、version（解析后的具体版本）、命中的路由文件、HTTP 方法与应用内路径、query 参数、调用方 IP 与 User-Agent、各阶段耗时（注册表解析、manifest 获取、模块加载、handler 执行）、响应业务码、总耗时、时间戳。缓存命中与回源等阶段不产生额外的记录行。trace 记录的产生不受网关日志级别配置的影响。

#### Scenario: 正常请求产生 trace

- **WHEN** 一个 API 请求完成
- **THEN** 进程 stdout 新增一条 JSON 记录，字段齐全，可通过 trace 标识唯一对应这次请求

#### Scenario: 失败请求同样产生 trace

- **WHEN** 请求因路由不存在或执行错误失败
- **THEN** 同样产生 trace 记录，业务码与错误摘要可见

#### Scenario: 记录调用来源

- **WHEN** 请求经 nginx 代理进入（携带 `X-Forwarded-For` / `X-Real-IP`），URL 带 query 参数
- **THEN** trace 记录中可见调用方 IP、User-Agent 与 query 参数

#### Scenario: 记录各阶段耗时

- **WHEN** 一个 API 请求完成
- **THEN** trace 记录含各阶段耗时，可定位时间花在注册表解析、manifest 获取、模块加载还是 handler 执行

#### Scenario: 调高日志级别 trace 仍产生

- **WHEN** 网关日志级别配置为 `error`
- **THEN** 每个请求的 trace 记录（含失败请求）仍然产生

### Requirement: 业务 console 输出进入请求 trace

路由模块里的 `console.log/info/warn/error/debug` 不直接打印到进程 stdout，而是按级别、消息内容和相对请求开始的偏移时间记入当前请求的 trace；并发请求的业务日志互不串扰。模块首次加载阶段的 console 直接到进程 stdout。单个请求记入 trace 的业务日志条数有上限，单条消息超长时截断；溢出条数在 trace 上可见，不丢失请求记录本身。

#### Scenario: handler 的日志可按请求回查

- **WHEN** handler 执行 `console.log('query users took 2ms')` 后返回
- **THEN** 该条消息出现在这次请求的 trace 记录里，带级别与偏移时间，进程 stdout 没有这条消息的裸输出

#### Scenario: 并发请求日志不串扰

- **WHEN** 两个不同请求并发执行且都打印日志
- **THEN** 各自的日志只出现在各自的 trace 记录中

#### Scenario: 失控的业务日志不撑爆 trace

- **WHEN** handler 在循环中打印超过上限数量的日志，且单条消息远超长度上限
- **THEN** 该请求的 trace 记录仍然完整产生：业务日志封顶、超长消息被截断，溢出条数在 trace 上可见

### Requirement: 内部错误细节只进 trace

未预期错误的错误消息与堆栈完整记入该请求的 trace，且在进程日志输出中只出现这一次；返回给调用方的 `message` 只包含 trace 标识的引用，不含内部地址、连接串、堆栈等细节。

#### Scenario: 堆栈只进 trace 不进响应

- **WHEN** handler 抛出带堆栈的未预期错误
- **THEN** 堆栈出现在 trace 记录中，响应体只有 `code: 500` 和含 trace 标识的简短 message

#### Scenario: 内部错误不在进程日志重复输出

- **WHEN** handler 抛出带堆栈的未预期错误
- **THEN** 进程日志（stdout 与 stderr）中不出现该堆栈的第二份拷贝；后续环节只允许输出不含堆栈的简短指引

### Requirement: trace 落盘与留存

配置了落盘目录（`TRACE_DIR`）时，每条 trace 记录同时追加写入该目录下按天命名的文件，格式为 JSON Lines（一行一事件）；stdout 的输出保持不变。日志文件超过保留天数（`TRACE_RETENTION_DAYS`，默认 30）后自动删除。未配置落盘目录时网关行为与现状一致（仅 stdout）。

#### Scenario: 请求落盘

- **WHEN** 配置了 `TRACE_DIR` 且一个 API 请求完成
- **THEN** 当天命名的日志文件新增一行 JSON，与 stdout 中的 trace 记录内容一致

#### Scenario: 部署重建后历史可查

- **WHEN** 网关容器被重建（重新部署）
- **THEN** 挂载目录中既有日志文件仍在，历史请求可查

#### Scenario: 过期文件被清理

- **WHEN** 日志目录中存在超过保留天数的文件
- **THEN** 该文件被自动删除，保留期内的文件不受影响

#### Scenario: 未配置落盘目录时保持现状

- **WHEN** 未配置 `TRACE_DIR`
- **THEN** trace 仅进 stdout，网关正常启动与执行

### Requirement: 响应携带 trace 标识

每个 `/api/*` 请求的响应（无论成功或失败）通过 `X-Trace-Id` 响应头返回本次请求的 trace 标识，调用方可凭该编号反馈问题。

#### Scenario: 正常响应携带 trace 标识

- **WHEN** 一个 `/api/*` 请求成功返回
- **THEN** 响应头包含 `X-Trace-Id`，其值与该请求 trace 记录的 trace 标识一致

#### Scenario: 失败响应同样携带

- **WHEN** 一个 `/api/*` 请求失败（如 `code: 500`）
- **THEN** 响应头同样包含 `X-Trace-Id`

### Requirement: 网关自身日志结构化

网关的运行日志（启动、停机、注册表刷新、连接池错误等内部消息）统一经同一日志出口输出：stdout 与落盘文件中均为结构化 JSON（含级别、时间、消息），不再出现裸文本行。启动时输出一条启动记录，含构建版本与实际生效的关键配置（存储模式、日志级别、落盘目录），使历史日志可对应到产生它的构建。

#### Scenario: 启动记录可识别构建与配置

- **WHEN** 网关启动完成
- **THEN** 日志中出现一条结构化启动记录，可见构建版本、存储模式、日志级别与落盘目录

#### Scenario: 内部消息不再裸文本

- **WHEN** 网关运行中产生内部消息（如注册表刷新失败、连接池错误）
- **THEN** 该消息以结构化 JSON 形式出现在 stdout 与落盘文件中
