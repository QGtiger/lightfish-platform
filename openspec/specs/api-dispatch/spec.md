# api-dispatch Specification

## Purpose

定义后端网关 API 入口的对外契约：所有 `/api/{appName}/{version}/*` 请求如何解析租户与版本、如何按接入配置解析 `latest`、停用的应用如何被拦截、路由如何匹配、方法如何约束，以及成功与错误的响应包络。调用方（业务前端、curl）只依赖这里的语义。

## Requirements

### Requirement: API 租户协议

网关处理形如 `/api/{appName}/{version}/<应用内路径>` 的所有方法请求：`appName` 与 `version` 从路径段解析，剩余部分作为应用内请求路径（为空时视为 `/`）。`appName` 只允许字母、数字和 `.``_``-`；`version` 只允许 `latest` 或纯数字。格式不合法的请求不进入执行流程，直接返回 `code: 400`。

#### Scenario: 合法请求进入执行流程

- **WHEN** 收到 `GET /api/app-tourbit/latest/hello`
- **THEN** 解析出 appName=`app-tourbit`、version=`latest`、应用内路径 `/hello`，进入版本解析与路由匹配

#### Scenario: 非法字符被拒绝

- **WHEN** 收到 `GET /api/app$tourbit/latest/hello` 或 `/api/app/2026abc/hello`
- **THEN** 返回 `code: 400` 的统一包络，不产生代码加载行为

#### Scenario: 版本段缺失被拒绝

- **WHEN** 收到只有 `/api/{appName}` 一个参数段的请求
- **THEN** 返回 `code: 400`

### Requirement: latest 从应用接入配置解析

`version` 为 `latest` 时，网关查询应用接入配置（`apps` 表）得到该应用当前版本，并按该版本继续执行。解析结果允许短暂缓存（TTL 级别为秒），无需刷新接口。

#### Scenario: latest 解析为当前版本

- **WHEN** 应用的 `currentVersion` 为 `20261211000001`，收到 `/api/app-x/latest/hello`
- **THEN** 网关按版本 `20261211000001` 加载产物并执行，trace 中记录解析出的版本

### Requirement: 停用与不存在的应用不可调用

应用在接入配置中不存在，或存在但已停用（`enabled = false`）时，无论 `latest` 还是固定版本号的请求，都返回 `code: 404`。启用的应用，其全部历史版本的固定版本请求都可调用；网关不校验版本号是否存在于发布历史（不存在的版本由产物缺失逻辑处理）。

#### Scenario: 停用后 latest 被拦截

- **WHEN** 应用的 `enabled` 被置为 `false`，收到 `/api/app-x/latest/hello`
- **THEN** 返回 `code: 404`

#### Scenario: 停用后固定版本也被拦截

- **WHEN** 应用已停用，收到浏览器页面此前发出的 `/api/app-x/20261211000001/hello`
- **THEN** 返回 `code: 404`，该应用的 API 整体下线

#### Scenario: 启用应用的历史版本不受回滚影响

- **WHEN** 应用启用且发生过回滚，旧页面带着旧版本号请求 `/api/app-x/<旧版本>/hello`
- **THEN** 该请求按旧版本正常执行（发布与回滚期间的新旧版本共存不受影响）

### Requirement: 路由匹配

应用内路径按该版本产物中 manifest 的 `pattern` 匹配，动态段 `:name` 提取为参数；静态路径优先于含动态段的路径。没有命中的路由返回 `code: 404`。

#### Scenario: 动态参数提取

- **WHEN** manifest 含 `/users/:id`，收到 `/api/app-x/latest/users/42`
- **THEN** 命中该路由，参数 `id=42` 提供给 handler

#### Scenario: 静态优先

- **WHEN** manifest 同时含 `/users/admin` 与 `/users/:id`，收到 `/users/admin`
- **THEN** 命中静态路由

#### Scenario: 未命中返回 404

- **WHEN** 收到应用内路径 `/nope` 且 manifest 无匹配
- **THEN** 返回 `code: 404`（不是 500）

### Requirement: HTTP 方法约束

路由模块声明了 `method`（单个或数组）时，不在允许列表内的请求方法返回 `code: 405`；未声明时所有方法放行。

#### Scenario: 声明之外的方法被拒

- **WHEN** 路由声明 `method = 'GET'`，收到 POST
- **THEN** 返回 `code: 405`

#### Scenario: 未声明的方法全放行

- **WHEN** 路由未声明 `method`
- **THEN** GET、POST 等任意方法都进入执行

### Requirement: 统一响应包络

handler 正常 `return` 的值包装为 `{ success: true, data: <返回值>, code: 200 }`；返回 Web `Response` 对象时原样透传不包装。抛出业务错误（携带业务码）时返回 `{ success: false, message, code: <业务码> }`；未预期错误返回 `code: 500`，且 HTTP 状态码对成功与错误都保持 200，真正的状态码只出现在 `code` 字段。

#### Scenario: 正常返回

- **WHEN** handler `return { hello: 'world' }`
- **THEN** 响应体为 `{"success":true,"data":{"hello":"world"},"code":200}`，HTTP 状态 200

#### Scenario: 业务错误携带业务码

- **WHEN** handler 抛出业务码为 1001 的业务错误
- **THEN** 响应体为 `{"success":false,"message":"<错误消息>","code":1001}`，HTTP 状态 200

#### Scenario: 内部错误不泄露细节

- **WHEN** 执行过程中发生未预期错误（如产物存储异常）
- **THEN** 响应 `code` 为 500，`message` 只包含可用于排查的 trace 标识，不含内部地址、堆栈等细节
