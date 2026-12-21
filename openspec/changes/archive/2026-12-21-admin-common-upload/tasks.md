# Tasks

## 1. 令牌校验全局化

- [x] 1.1 把 `AdminGuard` 提升为全局守卫：在 `app.module.ts` 以 `APP_GUARD` 注册，守卫内用 Reflector 读取元数据；新增 `@Public()` 装饰器并标在 `HealthController` 上。验证：不带令牌请求 `/health`、`/health/live`、`/health/ready` 仍按既有语义返回；不带令牌请求任意 `/routers/*` 返回 `code: 401`
- [x] 1.2 令牌的 provider 挪到 `AppModule`（全局守卫要能解析到），移除 `RoutersController` 上的 `@UseGuards(AdminGuard)` 避免重复校验。验证：`pnpm --filter frontend-gateway typecheck` 通过，现有 e2e 全绿，401 文案仍是「无效的管理令牌」
- [x] 1.3 令牌分级：新增可选 `UPLOAD_TOKEN`；`/routers/*` 只认 `ADMIN_TOKEN`，通用接口两把都认，未配置 `UPLOAD_TOKEN` 时只认 `ADMIN_TOKEN`。验证：守卫单测覆盖「上传令牌调管理接口被拒 / 调通用接口通过 / 管理令牌调通用接口通过 / 未配置上传令牌 / 令牌放在查询参数里不生效」
- [x] 1.4 e2e 回归（`test/app.e2e-spec.ts`，`e2e-env.ts` 补测试用的 `UPLOAD_TOKEN`）：令牌缺失、令牌错误、令牌放查询参数均 `code: 401`；`UPLOAD_TOKEN` 调 `POST /routers/app/deploy` 返回 `code: 401` 且不产生发布行为。验证：`pnpm --filter frontend-gateway test:e2e` 绿

## 2. 上传凭证接口

- [x] 2.1 新增 `src/modules/common/` 模块骨架：控制器挂 `POST /common/upload`，DTO 声明 `contentType`（必填）与 `scope`（可选），未声明的字段由现有的 `ValidationPipe({ whitelist: true })` 丢弃；模块引入 `AppModule` 并标记为接受分级令牌。验证：`pnpm --filter frontend-gateway typecheck` 通过
- [x] 2.2 类型白名单与扩展名映射（常量表：常见图片不含 svg、PDF、纯文本、JSON、音频、视频），完全一致匹配，拒绝信息列出允许的类型。验证：单测覆盖 `image/jpeg → .jpg`、`application/pdf → .pdf`、`video/mp4 → .mp4` 通过；`image/svg+xml`、`text/html`、`IMAGE/PNG`、`image/png; charset=utf-8` 被拒
- [x] 2.3 对象路径生成 `u/{scope}/{yyyy}/{MM}/{uuid}.{ext}`：scope 缺省 `common`，按小写字母、数字、`-`、`_` 且以字母或数字开头、不超过 32 位校验。验证：单测覆盖缺省分组、自定义分组 `app-checkin`、`../app` / `App Checkin` / `-app` / 33 位被拒、连续两次生成的 key 不同
- [x] 2.4 签名器：新增依赖 `ali-oss` 与 `@types/ali-oss`（版本与 CLI 一致），用 `signatureUrl` 生成 `PUT` 预签名地址，绑定 `Content-Type`，有效期取 `UPLOAD_URL_TTL_SECONDS`，客户端配置 `secure: true` 返回 https 地址；外面包一层最小接口。验证：`pnpm install` 后 lockfile 更新；单测用真实客户端加假密钥（纯本地计算，不发网络请求）断言 URL 的路径、`Expires`、`OSSAccessKeyId`、`Signature`，另用假签名器断言服务层传入的 key、方法、过期秒数、Content-Type
- [x] 2.5 `readUrl` 拼接：公开基址去掉尾部斜杠后与 `key` 拼接，不带签名信息；基址取 `UPLOAD_OSS_BASE_URL`（独立于产物桶的 `OSS_BASE_URL`），没配时用上传地址的主机名。验证：单测断言 `https://example.oss-cn-beijing.aliyuncs.com` + `u/common/2026/12/abc.png` 的拼接结果，以及未配基址时回落桶默认域名
- [x] 2.6 控制器接通：令牌通过后校验参数 → 生成 key → 签名 → 返回 HTTP 200 与 `{ key, putUrl, readUrl, expiresAt }`；对象存储未配置时返回 `code: 503` 且说明未配置。验证：e2e 覆盖 200（`e2e-env.ts` 补假的对象存储配置，检查 `data` 四个字段与 `putUrl` 的路径）、400（缺 `contentType` / 非法 scope / 非法类型）、401（无令牌）、503（未配置，用 `overrideProvider` 或单独的应用实例）、请求体里塞 `key` 字段被忽略
- [x] 2.7 保留路径：`gateway.middleware.ts` 的 `isReservedPath` 加入 `/common` 与 `/common/*`。验证：单测覆盖保留路径判定；e2e「带某个 app 的域名请求 `GET /common/upload`」返回接口层错误包络 `code: 404`，不是页面的 404 错误页

## 3. 配置与文档

- [x] 3.1 `Environment` 类新增 `UPLOAD_TOKEN`（可选）、`UPLOAD_URL_TTL_SECONDS`（默认 600，正整数）与对象存储密钥配置组四项（均可选）；`validateEnvironment` 加「全有或全无」校验。验证：`environment.spec.ts` 覆盖全部未配置通过、只配一部分启动失败并列出缺失项、空值当未配置、TTL 非法值报错
- [x] 3.2 `deploy/docker-compose.yml` 的 frontend-gateway 服务新增这七个变量的透传（沿用 `${VAR:-}` 写法，注释说明服务器上要填收窄权限的 RAM 密钥）。验证：`docker compose --env-file .env -f deploy/docker-compose.yml config` 的输出里 frontend-gateway 服务含这些键
- [x] 3.3 `.env.example` 前端网关段补上对象存储配置组、`UPLOAD_TOKEN`、`UPLOAD_URL_TTL_SECONDS` 的说明。验证：变量名与 README 环境变量表逐项一致
- [x] 3.4 `deploy/nginx.conf.example` 新增 `admin.lightfish.top` 的 server 段（转 `127.0.0.1:3000`），并以注释给出「页面域名上关闭 `/routers`、`/common`」的收编写法和先后顺序。验证：`nginx -t` 通过（本机没有 nginx 则人工核对语法与括号配对）
- [x] 3.5 README：前端网关环境变量表加新变量；「页面入口」的保留路径加 `/common*`；新增「通用接口」小节（`POST /common/upload` 的请求与响应示例、前端 `PUT` 示例、令牌分级、令牌不要进公开页面）；把「网关不持有对象存储的密钥」改成「只持有 `u/*` 前缀写入的签名密钥」。验证：文档里的示例与 e2e 断言的包络逐字段一致
- [x] 3.6 README「部署」小节加上线清单：RAM 用户与授权范围（仅 `acs:oss:*:*:<bucket>/u/*` 的 `oss:PutObject`）、桶的 CORS 规则（来源、方法 `PUT`、允许头）、DNS 与证书确认、服务器 `.env`、nginx vhost，以及「先升级镜像、后逐项配置」的顺序。验证：清单每一步都能独立核对，没有需要读代码才知道的信息

## 4. 整体验证

- [x] 4.1 全量检查：`pnpm --filter frontend-gateway test`（单测 + e2e）、`typecheck`、`build` 全部通过。验证：命令退出码 0
- [x] 4.2 镜像：`docker compose --env-file .env -f deploy/docker-compose.yml build frontend-gateway` 成功，容器启动后 `/health` 返回 200。验证：`ali-oss` 随生产依赖进入镜像，页面与管理接口行为与升级前一致

## 5. 上线与验收（服务器和阿里云侧，需要你操作或授权）

- [x] 5.1 阿里云：新建 RAM 用户，只授上传桶 `u/*` 前缀的 `oss:PutObject`，创建 AccessKey。验证：用这把密钥往上传桶 `u/test/x.png` 写成功，往 `u/` 之外的路径写被拒（403）（2026-12-21 完成并两轮验证：第一轮按旧方案对 `lf-frontend/u/*` 验证通过；用户改为独立桶 `lf-app-oss` 后把策略 Resource 改成 `acs:oss:*:*:lf-app-oss/u/*`，第二轮实测 `u/test/x.png => 写入成功 200`、`zz-permission-test/x.png => 被拒 AccessDenied 403`。原「确认没有名为 u 的 app」一项因独立成桶而不再需要。**遗留：该 AccessKey 曾出现在对话里，轮换前不用于长期配置**）
- [x] 5.2 桶的 CORS：上传桶放行后台页面来源和本地调试来源的 `PUT`。验证：浏览器里对 `putUrl` 的预检请求返回 200 且带 `Access-Control-Allow-Methods: PUT`（2026-12-21 实测：`lf-app-oss` 配好跨域规则后，对 `https://admin.lightfish.top` 与 `http://localhost:5173` 的预检均返回 200，`Access-Control-Allow-Origin: *`、方法含 `PUT`、`Access-Control-Allow-Headers: content-type`）
- [x] 5.3 服务器：确认 `admin.lightfish.top` 的 DNS 与证书；nginx 加 vhost；`.env` 补齐配置；重建前端网关。验证：`https://admin.lightfish.top/health` 返回 200；无令牌请求 `/common/upload` 返回 `code: 401`（2026-12-21 完成：DNS 为 `*.lightfish.top` 泛域名 A 记录、证书为 Let's Encrypt 泛域名证书（至 2027-02-10）均无需动；助手经 ssh 新建 `/etc/nginx/conf.d/admin.lightfish.top.conf`（照 config.conf 里 api 块的风格，证书路径复用 `/etc/nginx/ssl/lightfish.top/`，`nginx -t` 过、reload 成功、`nginx -T` 确认加载）；`.env` 追加 `UPLOAD_TOKEN`（服务器现场生成）+ 四项密钥；`up -d --build frontend-gateway` 重建成功，容器 healthy）
- [x] 5.4 端到端验收：申请凭证 → `PUT` 一个真实的 png → `readUrl` 能读到；`UPLOAD_TOKEN` 调 `/routers/*` 被拒；类型不符、过期券、对 `putUrl` 发 `GET` 均被对象存储拒绝。验证：每项 curl 的实际输出记在本任务的备注里（2026-12-21 实测 9/9：无令牌 401；申请成功返回四字段（`u/acceptance/2026/12/<uuid>.png`，签名用 RAM 密钥，`expiresAt` +10 分钟）；`PUT` 200；`readUrl` 200 `image/png`；对 `putUrl` 发 `GET` 被 OSS 拒（`SignatureDoesNotMatch` 403）；`Content-Type` 不符 `PUT` 403；`UPLOAD_TOKEN` 调 `app/deploy` 401 且未产生发布；`image/svg+xml` 400 列出白名单；`scope=../app` 400。过期券场景未单独实测（有效期 600 秒由 SDK 签名保证，`expiresAt` 值已核对）；验收对象留在 `u/acceptance/` 与 `u/test/`，可在控制台清理）

## Workflow follow-up

- 归档本 change（两个新能力 `token-guard`、`common-upload` 进主 spec）。
- 后续候选（不在本 change）：`/routers/*` 与 `/common/*` 收编到 admin 域名并关闭页面域名入口；发布接口的保留 app 名校验（`u`）；终端用户上传（app 路由鉴权 + 后端网关注入签名能力）；上传记账与 `complete`；文件大小硬限制（表单上传）；CORS 收紧。
