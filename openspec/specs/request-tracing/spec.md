# request-tracing Specification

## Purpose

定义后端网关的可观测性行为：每个 API 请求产生什么记录、业务代码的 console 输出去向、内部错误的细节如何保管。目标是在多应用单进程的架构下，任何一条请求都能凭 trace 标识查到底，同时不把内部信息泄露给调用方。

## Requirements

### Requirement: 每请求一条 trace 记录

每个进入执行流程的 API 请求在进程标准输出产生一条结构化（JSON）记录，至少包含：trace 标识、appName、version（解析后的具体版本）、命中的路由文件、HTTP 方法与应用内路径、响应业务码、总耗时、时间戳。缓存命中与回源等阶段不产生额外的记录行。

#### Scenario: 正常请求产生 trace

- **WHEN** 一个 API 请求完成
- **THEN** 进程 stdout 新增一条 JSON 记录，字段齐全，可通过 trace 标识唯一对应这次请求

#### Scenario: 失败请求同样产生 trace

- **WHEN** 请求因路由不存在或执行错误失败
- **THEN** 同样产生 trace 记录，业务码与错误摘要可见

### Requirement: 业务 console 输出进入请求 trace

路由模块里的 `console.log/info/warn/error/debug` 不直接打印到进程 stdout，而是按级别、消息内容和相对请求开始的偏移时间记入当前请求的 trace；并发请求的业务日志互不串扰。模块首次加载阶段的 console 直接到进程 stdout。

#### Scenario: handler 的日志可按请求回查

- **WHEN** handler 执行 `console.log('query users took 2ms')` 后返回
- **THEN** 该条消息出现在这次请求的 trace 记录里，带级别与偏移时间，进程 stdout 没有这条消息的裸输出

#### Scenario: 并发请求日志不串扰

- **WHEN** 两个不同请求并发执行且都打印日志
- **THEN** 各自的日志只出现在各自的 trace 记录中

### Requirement: 内部错误细节只进 trace

未预期错误的错误消息与堆栈完整记入该请求的 trace；返回给调用方的 `message` 只包含 trace 标识的引用，不含内部地址、连接串、堆栈等细节。

#### Scenario: 堆栈只进 trace 不进响应

- **WHEN** handler 抛出带堆栈的未预期错误
- **THEN** 堆栈出现在 trace 记录中，响应体只有 `code: 500` 和含 trace 标识的简短 message
