# token-guard Specification

## Purpose

定义前端网关接口层的令牌校验：哪些接口必须带令牌、哪把令牌能通过哪类接口、令牌缺失或不匹配时如何拒绝。调用方（发布工具、后台页面）只依赖这里的语义。

## Requirements

### Requirement: 接口层默认要求令牌

前端网关接口层的全部接口必须（MUST）默认要求请求头 `Authorization: Bearer <token>` 携带有效令牌，新增接口无需单独声明即受保护。健康探针保持免令牌，页面入口不要求令牌。

#### Scenario: 新接口默认受保护

- **WHEN** 不带令牌请求一个未做任何显式声明的接口（如 `POST /common/upload`）
- **THEN** 请求被拒绝，返回 `code: 401`，接口逻辑不执行

#### Scenario: 健康探针免令牌

- **WHEN** 不带令牌请求 `GET /health`、`GET /health/live`、`GET /health/ready`
- **THEN** 探针按既有语义返回（HTTP 200 或 503），不因缺少令牌被拒绝

#### Scenario: 页面入口不受影响

- **WHEN** 浏览器不带令牌访问一个已接入应用的页面地址
- **THEN** 正常返回页面

### Requirement: 令牌不合法时统一拒绝

令牌只能从 `Authorization` 请求头读取，且必须（MUST）用恒定时间比较与配置值比对。令牌缺失、不是 Bearer 格式、或与配置值不一致时，响应统一为 HTTP 200 与错误包络 `{ success: false, code: 401, message: '无效的管理令牌' }`。

#### Scenario: 令牌缺失或不匹配

- **WHEN** 请求 `GET /routers/document/read` 时未带 `Authorization` 头，或携带的令牌与 `ADMIN_TOKEN` 不一致
- **THEN** 返回 HTTP 200 与 `{ success: false, code: 401, message: '无效的管理令牌' }`

#### Scenario: 令牌放在查询参数中不生效

- **WHEN** 请求 `GET /routers/document/read?token=<ADMIN_TOKEN>`，不带 `Authorization` 头
- **THEN** 返回 `code: 401`

### Requirement: 管理接口只认管理令牌

应用接入配置接口（`/routers/*`）必须（MUST）只接受 `ADMIN_TOKEN`；`UPLOAD_TOKEN` 无论是否配置都不能通过。

#### Scenario: 上传令牌不能调管理接口

- **WHEN** 已配置 `UPLOAD_TOKEN`，用它请求 `POST /routers/app/deploy`
- **THEN** 返回 `code: 401`，不产生任何发布行为

#### Scenario: 管理令牌照常可用

- **WHEN** 用 `ADMIN_TOKEN` 请求 `POST /routers/app/deploy`
- **THEN** 令牌校验通过

### Requirement: 通用接口接受分级令牌

通用接口（`/common/*`）必须（MUST）同时接受 `ADMIN_TOKEN` 与 `UPLOAD_TOKEN`。`UPLOAD_TOKEN` 未配置时只接受 `ADMIN_TOKEN`；空值不能通过校验。

#### Scenario: 上传令牌可以调通用接口

- **WHEN** 已配置 `UPLOAD_TOKEN`，用它请求 `POST /common/upload`
- **THEN** 令牌校验通过，进入接口逻辑

#### Scenario: 管理令牌同样可以调通用接口

- **WHEN** 用 `ADMIN_TOKEN` 请求 `POST /common/upload`
- **THEN** 令牌校验通过，进入接口逻辑

#### Scenario: 未配置上传令牌时只认管理令牌

- **WHEN** 未配置 `UPLOAD_TOKEN`，携带任意不是 `ADMIN_TOKEN` 的令牌请求 `POST /common/upload`
- **THEN** 返回 `code: 401`

### Requirement: 令牌校验先于参数校验

令牌校验必须（MUST）先于请求体校验执行：令牌不合法时，无论请求体是否有效，都只返回令牌错误。

#### Scenario: 无令牌且请求体非法

- **WHEN** 不带令牌请求 `POST /common/upload`，请求体为空
- **THEN** 返回 `code: 401`，而不是参数错误
