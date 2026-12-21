# Proposal

## Why

平台需要一个「通用资源上传」能力：后台页面把图片等文件传进对象存储，而文件流不经过网关。做法是网关签发预签名地址（`putUrl` 写、`readUrl` 读），前端拿到后直传对象存储。签发凭证的接口等于「往平台的 bucket 写入」的入口，**必须带限制**。前端网关已经有管理令牌体系（`ADMIN_TOKEN` + `AdminGuard`），把上传凭证接口放进同一个信任域、再用独立域名 `admin.lightfish.top` 收口，是改动最小、边界也最清楚的做法。

## What Changes

- **接口层默认令牌校验**：`AdminGuard` 从「挂在 `RoutersController` 上」提升为**全局守卫**——前端网关控制器层的接口默认都要带 `Authorization: Bearer <token>`，只有显式标记为公开的接口豁免（健康探针）。`/routers/*` 的请求头、令牌、`code: 401` 文案都不变。
- **令牌分级**：新增可选的 `UPLOAD_TOKEN`。`/routers/*` 只认 `ADMIN_TOKEN`；`/common/*` 两把都认。后台页面只持有 `UPLOAD_TOKEN`，不接触平台 root 令牌。
- **新接口 `POST /common/upload`**：令牌通过后返回 `{ key, putUrl, readUrl, expiresAt }`。`putUrl` 只能 `PUT`、限时有效、绑定 `Content-Type`；对象路径由网关生成（`u/{scope}/{yyyy}/{MM}/{uuid}.{ext}`）；类型走白名单。网关只做本地签名，不接收文件内容，签发时不访问对象存储。
- **前端网关开始持有对象存储的签名密钥**：README「和旧版的差异」里的「网关不持有对象存储的密钥」是有意为之的约定，本 change 有意反转——上传走**独立的上传桶**（`lf-app-oss`，与打包产物桶 `lf-frontend` 分离），网关持有一把**只授该桶 `u/*` 前缀写入**的 RAM 密钥。对外接口没有破坏性变化。
- **部署形态**：nginx 新增 `admin.lightfish.top` → 前端网关（3000）；阿里云侧新增 RAM 用户（仅 `u/*` 的 PutObject）和桶的 CORS 规则。
- **不变**：后端网关零改动；页面域名上 `/routers/*` 的可达性不变（收编到 admin 域名是后续 change）。

前提（探索阶段确认）：调用方只有受信工具和后台页面——token 由人或工具持有，不进任何公开页面的打包产物。app 终端用户的上传不在这条路上。

## Capabilities

### New Capabilities

- `token-guard`：前端网关接口层的令牌校验——哪些接口必须带令牌、哪把令牌能过哪类接口、无令牌或错令牌时的拒绝响应。
- `common-upload`：通用资源上传凭证的签发——请求与响应契约、对象路径的生成规则、类型白名单、未配置密钥时的行为、`/common` 路径的归属。

### Modified Capabilities

（无——`gateway-health` 的探针语义不变，健康端点只是被显式标记为免令牌。）

## Impact

- **代码（`apps/frontend-gateway`）**
  - 守卫全局化 + 公开标记；`RoutersController` 上的按控制器守卫移除
  - 新增通用接口模块：`POST /common/upload` 的控制器、DTO、路径生成与签名器
  - `gateway.middleware.ts` 的保留路径加入 `/common*`
  - `config/environment.ts` 新增 `UPLOAD_TOKEN`、`UPLOAD_URL_TTL_SECONDS` 与对象存储配置组
  - 依赖：`ali-oss` + `@types/ali-oss`（与 CLI 同款）
  - 测试：单测（守卫分级、路径生成、类型白名单、签名器、环境变量分组校验）+ e2e（`/common/upload` 的 401 / 400 / 503 / 200，健康探针免令牌与 `/routers` 401 的回归）
- **部署**
  - `deploy/docker-compose.yml`（frontend-gateway 服务新增环境变量透传）、`.env.example`、`deploy/nginx.conf.example`（admin vhost）
  - 服务器与阿里云侧的手工步骤：DNS 与证书、nginx vhost、RAM 用户与授权、桶的 CORS 规则、服务器 `.env`
- **文档**：`README.md`——环境变量表、页面入口的保留路径、通用接口说明，以及修正「网关不持有对象存储的密钥」的表述
- **兼容性**：上传的四项密钥配置全有或全无；未配置时 `/common/upload` 在令牌校验之后返回 `code: 503`，现有部署升级镜像后页面与管理接口的行为不变。读取地址基址用独立变量 `UPLOAD_OSS_BASE_URL`（可选），后端网关的 `OSS_BASE_URL`（产物桶）不受本 change 影响
- **范围外**
  - 终端用户上传（需要 app 自己的路由鉴权，再由后端网关注入的签名能力发券，另立 change）
  - 上传记账、`complete` 确认步骤、孤儿文件清理
  - 文件大小硬限制（`PUT` 预签名限不了大小；需要时改 PostObject 表单上传）
  - 把 `/routers/*` 收编到 admin 域名并关闭页面域名入口
  - 把 `u` 登记为保留的 app 名（桶内 `u/` 前缀与 `{appName}/{version}/` 产物前缀不冲突的前提）
