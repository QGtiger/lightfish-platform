# dynamic-execution Specification

## Purpose

定义代码产物的获取、缓存与执行约束：网关按「应用名 + 版本」从产物存储拉取路由清单和路由模块，在受控沙箱中执行，并限定代码可见的资源。这是「找到代码、执行代码」的运行时行为契约，存储实现（OSS 或本地目录）对其透明。

## Requirements

### Requirement: 产物获取路径约定

产物存储的路径约定为：路由清单在 `{存储根}/{appName}/{version}/server/manifest.json`，路由模块在 `{存储根}/{appName}/{version}/server/{file}`。网关支持两种存储：配置了对象存储基址（OSS_BASE_URL）时经 HTTP 拉取，否则从本地目录（LOCAL_DEV_DIR）读取；两者必配其一。路由清单存在但引用的模块文件缺失时视为部署不一致，返回 `code: 500`；路由清单不存在视为该版本无产物，返回 `code: 404` 并做短暂负缓存，相同「应用 + 版本」在负缓存有效期内不再回源。存储拒绝访问（如对象存储返回 403，常见于签名 URL 过期或权限变更）不属于「产物不存在」：返回 `code: 500`，**不进入负缓存**，日志中的错误信息需提示是访问被拒（权限/签名）而非产物缺失，避免误导排障和回源风暴。

#### Scenario: 从对象存储拉取产物

- **WHEN** 配置了 OSS_BASE_URL，收到 `/api/app-x/v1/hello` 且 OSS 上存在对应产物
- **THEN** 网关从 `{OSS_BASE_URL}/app-x/v1/server/` 拉取 manifest 与 `hello.js` 并执行

#### Scenario: 本地目录开发模式

- **WHEN** 未配置 OSS_BASE_URL，LOCAL_DEV_DIR 指向本地产物目录
- **THEN** manifest 与模块从该目录读取，行为与远端一致

#### Scenario: 清单缺失 404 并负缓存

- **WHEN** 请求的「应用 + 版本」在存储中没有 manifest.json
- **THEN** 返回 `code: 404`；负缓存有效期内对同一「应用 + 版本」的重复请求不再发起回源

#### Scenario: 模块缺失返回 500

- **WHEN** manifest 命中路由，但引用的 `.js` 文件在存储中不存在
- **THEN** 返回 `code: 500`（部署不一致需要人排查，与无产物区分开）

#### Scenario: 存储拒绝访问返回 500 且不进负缓存

- **WHEN** 对象存储对 manifest 或模块请求返回 403（签名过期、权限变更等）
- **THEN** 返回 `code: 500`，该「应用 + 版本」不进入负缓存（后续请求仍会回源，权限恢复后自动痊愈），日志错误信息提示访问被拒而非产物缺失

### Requirement: 产物缓存与并发去重

manifest 与路由模块分别有容量上限的缓存，容量满后按最近使用淘汰。同一资源的并发首次请求只发起一次回源与编译，其余请求共享同一结果。

#### Scenario: 并发首查只回源一次

- **WHEN** 缓存为空时并发请求同一「应用 + 版本」的同一资源
- **THEN** 产物存储只收到一次该资源的读取

#### Scenario: 缓存容量受限

- **WHEN** 缓存条数超过配置上限
- **THEN** 最久未使用的条目被淘汰，后续请求可重新回源，服务不受影响

### Requirement: 沙箱约束

路由模块在与网关主代码隔离的上下文中执行：模块 `require` 仅允许白名单（业务框架及其子路径、少量内置模块），白名单外的模块导致该请求返回 `code: 500`；沙箱内可见的环境变量仅限白名单键（默认只暴露 `NODE_ENV`），数据库密码等网关配置对业务代码不可见；模块加载（编译）阶段有超时保护，超时的加载返回 `code: 500`。

#### Scenario: 白名单外的依赖被拒绝

- **WHEN** 路由模块 `require` 了一个不在白名单里的 npm 包
- **THEN** 该请求返回 `code: 500`，错误信息指明模块被拒绝，网关进程不受影响

#### Scenario: 业务代码看不到网关配置

- **WHEN** 路由模块读取沙箱内的 `process.env`
- **THEN** 只能看到白名单键（默认仅 `NODE_ENV`），`DATABASE_URL` 等网关环境变量不可见

#### Scenario: 白名单内的依赖可用

- **WHEN** 路由模块 `require` 白名单内的模块（如 ORM 与业务框架）
- **THEN** 正常加载并执行

### Requirement: handler 执行超时

handler 单次执行有超时上限（可配置，默认 10 秒）。超时的请求返回 `code: 503`，且网关进程在超时后继续正常服务后续请求。

#### Scenario: 死循环 handler 被超时中断

- **WHEN** 某路由 handler 内含同步死循环，请求该路由
- **THEN** 到达超时上限后返回 `code: 503`；随后请求其他路由仍正常返回

### Requirement: 注入给 handler 的执行上下文

handler 通过请求上下文获取：数据库实例（共享连接池的 ORM 实例，未配置数据库时为空）、路由参数、appName、version（解析后的具体版本）。

#### Scenario: handler 使用数据库与参数

- **WHEN** handler 调用 `c.get('db')` 查库并用 `c.get('params')` 取路径参数
- **THEN** 数据查询成功，参数与 URL 一致；`appName`/`version` 与解析结果一致
