# common-upload Specification

## Purpose

定义平台通用资源的上传凭证签发：受信调用方如何申请、拿到什么、对象放在哪里、哪些类型允许，以及密钥未配置时的行为。文件内容不经过网关，由调用方直传对象存储。

## Requirements

### Requirement: 申请上传凭证

系统必须（MUST）提供 `POST /common/upload`：请求体为 `{ contentType, scope? }`。令牌校验通过且参数合法时，返回 HTTP 200 与 `{ success: true, code: 200, data: { key, putUrl, readUrl, expiresAt } }`，其中 `key` 是对象路径，`putUrl` 是上传地址，`readUrl` 是读取地址，`expiresAt` 是 `putUrl` 的失效时间（ISO 8601，UTC）。

#### Scenario: 申请成功

- **WHEN** 带有效令牌请求 `POST /common/upload`，请求体为 `{ "contentType": "image/png" }`
- **THEN** 返回 HTTP 200，`data` 含 `key`、`putUrl`、`readUrl`、`expiresAt`；`putUrl` 指向对象存储且路径与 `key` 一致；`expiresAt` 晚于当前时间

#### Scenario: 缺少类型

- **WHEN** 带有效令牌请求 `POST /common/upload`，请求体中没有 `contentType`
- **THEN** 返回 `code: 400`，不签发凭证

#### Scenario: 请求体含未声明的字段

- **WHEN** 带有效令牌请求 `POST /common/upload`，请求体为 `{ "contentType": "image/png", "key": "app-x/1/index.html" }`
- **THEN** 调用方传入的 `key` 被忽略，签发出的 `key` 仍由网关生成

### Requirement: 上传地址的约束

`putUrl` 必须（MUST）满足：只能执行 `PUT`；自签发起在 `UPLOAD_URL_TTL_SECONDS` 内有效（默认 600 秒）；签名绑定申请时的 `contentType`，上传时必须携带取值相同的 `Content-Type` 请求头。

#### Scenario: 有效期内上传

- **WHEN** 在 `expiresAt` 之前，用 `putUrl` 发起 `PUT`，请求体为文件内容，请求头 `Content-Type` 与申请时的 `contentType` 一致
- **THEN** 对象存储接受写入，对象落在 `key` 对应的路径

#### Scenario: 过期后上传

- **WHEN** 当前时间已超过 `expiresAt`，再用 `putUrl` 发起 `PUT`
- **THEN** 对象存储拒绝写入

#### Scenario: 类型与签名不一致

- **WHEN** 用 `putUrl` 上传时携带的 `Content-Type` 与申请时的 `contentType` 不同
- **THEN** 对象存储拒绝写入

#### Scenario: 用于读取或删除

- **WHEN** 对 `putUrl` 发起 `GET` 或 `DELETE`
- **THEN** 对象存储拒绝

### Requirement: 读取地址是公开直链

`readUrl` 必须（MUST）由公开读取基址与 `key` 拼接而成，不携带签名信息，不随时间过期。公开读取基址取 `UPLOAD_OSS_BASE_URL`；未配置时取 `putUrl` 的主机名（对象存储为该 bucket 提供的默认域名）。对象能否被匿名读取取决于 bucket 的访问控制。

#### Scenario: 读取地址的构成

- **WHEN** 申请成功，`UPLOAD_OSS_BASE_URL` 为 `https://example.oss-cn-beijing.aliyuncs.com`，`key` 为 `u/common/2026/12/abc.png`
- **THEN** `readUrl` 为 `https://example.oss-cn-beijing.aliyuncs.com/u/common/2026/12/abc.png`

#### Scenario: 未配置公开基址

- **WHEN** `OSS_BASE_URL` 未配置，bucket 为 `example`、地域为 `oss-cn-beijing`
- **THEN** `readUrl` 的主机名是 `example.oss-cn-beijing.aliyuncs.com`，与 `putUrl` 的主机名相同

### Requirement: 对象路径由网关生成

对象路径必须（MUST）由网关生成为 `u/{scope}/{yyyy}/{MM}/{uuid}.{ext}`。`scope` 取自请求，缺省为 `common`，只允许小写字母、数字、`-`、`_`，以字母或数字开头，长度不超过 32。`uuid` 由网关随机生成，`ext` 由 `contentType` 映射。调用方不能指定路径的其余部分。

#### Scenario: 默认分组

- **WHEN** 申请时未传 `scope`，`contentType` 为 `image/png`
- **THEN** `key` 形如 `u/common/2026/12/<uuid>.png`

#### Scenario: 自定义分组

- **WHEN** 申请时 `scope` 为 `app-checkin`，`contentType` 为 `application/pdf`
- **THEN** `key` 形如 `u/app-checkin/2026/12/<uuid>.pdf`

#### Scenario: 非法分组

- **WHEN** 申请时 `scope` 为 `../app`、`App Checkin`、`-app` 或长度超过 32
- **THEN** 返回 `code: 400`，不签发凭证

#### Scenario: 两次申请得到不同路径

- **WHEN** 以相同请求体连续申请两次
- **THEN** 两次返回的 `key` 互不相同

### Requirement: 类型白名单

`contentType` 必须（MUST）与类型白名单中的某一项完全一致（区分大小写，不含参数）。白名单覆盖常见图片、PDF、纯文本、JSON、音频、视频类型，不包含 `svg`、`html` 等可内嵌脚本的类型。不在白名单内时返回 `code: 400`，提示信息列出允许的类型。

#### Scenario: 白名单内的类型

- **WHEN** `contentType` 依次为 `image/jpeg`、`application/pdf`、`video/mp4`
- **THEN** 三次都签发成功，`key` 的扩展名分别为 `.jpg`、`.pdf`、`.mp4`

#### Scenario: 白名单外的类型

- **WHEN** `contentType` 为 `image/svg+xml` 或 `text/html`
- **THEN** 返回 `code: 400`，不签发凭证

#### Scenario: 类型写法不规范

- **WHEN** `contentType` 为 `IMAGE/PNG` 或 `image/png; charset=utf-8`
- **THEN** 返回 `code: 400`

### Requirement: 签发不传输文件内容

网关在签发凭证时必须（MUST）只在本地计算签名：不接收文件内容，也不访问对象存储。文件内容由调用方直接上传到对象存储，读取也直接走对象存储。

#### Scenario: 签发不依赖对象存储可达

- **WHEN** 网关到对象存储的网络不通，此时申请上传凭证
- **THEN** 接口照常返回凭证

### Requirement: 密钥未配置时的行为

对象存储的密钥配置（`OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEYID`、`OSS_ACCESS_KEYSECRET`）必须（MUST）全有或全无。只配置其中一部分时网关启动失败并列出缺失项；全部未配置时网关正常启动，`POST /common/upload` 在令牌校验通过后返回 `code: 503`，页面与管理接口不受影响。`UPLOAD_OSS_BASE_URL` 是读取地址的可选覆盖项，不参与这组校验。

#### Scenario: 全部未配置

- **WHEN** 对象存储配置全部缺省，网关启动后带有效令牌请求 `POST /common/upload`
- **THEN** 网关正常启动；接口返回 `code: 503`，`message` 说明上传服务未配置

#### Scenario: 只配置一部分

- **WHEN** 只配置了 `OSS_REGION` 与 `OSS_BUCKET`，没有配置访问密钥
- **THEN** 网关启动失败，错误信息列出缺失的配置项

#### Scenario: 只配置了公开基址

- **WHEN** 只配置了 `UPLOAD_OSS_BASE_URL`，四项密钥配置都没有
- **THEN** 前端网关正常启动；带有效令牌请求 `POST /common/upload` 返回 `code: 503`

#### Scenario: 未配置时仍先校验令牌

- **WHEN** 对象存储配置全部缺省，不带令牌请求 `POST /common/upload`
- **THEN** 返回 `code: 401`

### Requirement: 通用接口路径不被页面入口接管

`/common` 与 `/common/*` 必须（MUST）属于网关自己的接口路径，页面入口不得把它们当作页面请求处理；页面入口对其他路径的处理规则不变。

#### Scenario: 页面域名下访问通用接口路径

- **WHEN** 带某个应用的域名请求 `GET /common/upload`
- **THEN** 不按「域名 + 路径」去匹配应用，返回接口层的错误包络（`code: 404`），而不是页面的 404 错误页
