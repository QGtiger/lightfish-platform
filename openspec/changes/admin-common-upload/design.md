# Design

## Context

动机见 proposal.md 的 Why。这里只列约束实现方式的现状。

- **前端网关**（`apps/frontend-gateway`，Nest + Express）分两层：页面入口是中间件（只处理 `GET`/`HEAD`，按「Host + 路径」找 app，`/health*`、`/routers*` 是保留路径）；接口是控制器，目前只有 health 和 routers 两类。
- **令牌校验是按控制器挂的**：`AdminGuard` 只挂在 `RoutersController` 上，比对 `Authorization: Bearer <token>` 与 `ADMIN_TOKEN`（恒定时间比较），失败抛 `UnauthorizedException('无效的管理令牌')`。e2e 测试断言了这条文案。
- **响应包络**：成功 `{ success: true, data, code: 200 }`，失败 `{ success: false, code, message }`，HTTP 状态码固定 200（真正的状态码在 `code` 里）。
- **配置校验**：`Environment` 类 + class-validator，启动时校验，失败一次列出所有问题；`.env` 里的空值当作未配置。
- **网关不持有任何对象存储密钥**，README「和旧版的差异」把它列为有意为之的约定。桶是公共读（后端网关裸 HTTP 拉产物），CLI 用发布方本机的密钥直传，对象布局是 `{appName}/{version}/...`。
- **`ADMIN_TOKEN` 等于平台 root**：`/routers/*` 能发布、删除、回滚任意 app。持有它的只有发布工具。
- **nginx**：页面域名 `location /` 整段转给 3000，所以每个 app 域名都能打到 `/routers/*`；`api.lightfish.top` 转 3001。

请求链路：

```
 admin page / tool                  admin.lightfish.top          OSS
   |                                      |                      |
   | 1. POST /common/upload               |                      |
   |    Authorization: Bearer <token>     |                      |
   |------------------------------------->|                      |
   |                                      | global guard         |
   |                                      | make key + sign      |   local only,
   | 2. { key, putUrl, readUrl, expiresAt}|                      |   no OSS call
   |<------------------------------------|                      |
   |                                                             |
   | 3. PUT putUrl  (file bytes)                                |
   |------------------------------------------------------------>|
   | 4. GET readUrl                                              |
   |------------------------------------------------------------>|
```

## Goals / Non-Goals

**Goals:**

- 默认受保护：以后新增控制器接口不需要记得加守卫
- 后台页面拿不到 root 令牌也能上传
- 网关只签名：不碰文件内容，签发不依赖对象存储可达
- 存量行为零变化：`/routers/*` 的请求头、令牌、401 文案；健康探针；页面入口
- 功能可开关：未配置对象存储时，现有部署升级镜像后一切照旧

**Non-Goals:**

- 不改 nginx 页面域名对 `/routers/*`、`/common/*` 的可达性（收编到 admin 域名是后续 change）
- 不收紧 CORS（`app.enableCors()` 保持全放开，另算加固项）
- 不做上传记账、`complete` 确认、孤儿文件清理
- 不做文件大小硬限制

## Decisions

### 1. 上传接口放前端网关，经 `admin.lightfish.top` 暴露

- 守卫现成；前端网关有平台库的写权限，以后要记账、配额，加表顺手。
- 后端网关零改动：公网 API 网关不引入对象存储密钥，也不新增鉴权面。
- 域名只是 nginx 层的事。应用不感知 Host，`admin.lightfish.top` 转 `127.0.0.1:3000` 即可。
- 备选：放后端网关（`api.lightfish.top/common/*`）。URL 形状更贴前端已认识的 `SERVER_API`，但要从零加守卫，还要给公网 API 网关引入密钥。等以后需要给租户路由注入签名能力时再动它更合适。

### 2. 守卫全局化：全局守卫 + 显式公开标记

- `AdminGuard` 提升为全局守卫（`APP_GUARD`），控制器层的接口默认全部要令牌；健康控制器标 `@Public()` 豁免。
- `RoutersController` 上的 `@UseGuards(AdminGuard)` 删除，避免同一次请求校验两遍。
- 拒绝响应保持 `UnauthorizedException('无效的管理令牌')`，经 `CommonFilter` 变成 `{ success: false, code: 401, message }`，与现在逐字节一致。
- Nest 的执行顺序是中间件 → 守卫 → 管道 → 控制器。守卫在管道之前，所以无令牌时先得到 401，而不是请求体校验的 400。
- 备选：维持按控制器挂守卫。每加一个控制器都要记得挂，漏了就是一个匿名接口；这次新增的通用接口正是最容易漏的场景。

### 3. 两级令牌：`ADMIN_TOKEN` + 可选的 `UPLOAD_TOKEN`

- 提议是用 `ADMIN_TOKEN` 校验通用接口。问题在于后台页面为了上传就得持有它，等于把平台 root 放进页面的 `sessionStorage`，任何一处 XSS 都是全平台沦陷。
- 分级后守卫逻辑不变，只多认一个密钥：`/routers/*` 只认 `ADMIN_TOKEN`；`/common/*` 两把都认。未配置 `UPLOAD_TOKEN` 时行为与只有一把令牌完全相同。
- 空值不是令牌：`Environment` 里 `UPLOAD_TOKEN` 可选，现有的 `stripBlanks` 已把 `.env` 的空值当作未配置。
- 备选：每应用一把令牌（存在接入配置里）。可以单独吊销，但需要发令牌的管理接口和存储，超出这次的范围。

### 4. 预签名 `PUT`，不做表单上传

- 调用方是受信的，`PUT` 的前端代码只有一行：`fetch(putUrl, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } })`。
- 签名绑定 `Content-Type`：上传时的声明类型不能改，配合类型白名单把 `html`、`svg` 挡在外面。
- 表单上传（PostObject）能在 policy 里写死大小上限，但要手写 policy 签名，代码量是前者的几倍。调用方受信时不值得，列为需要硬限时的升级路径。

### 5. 签名交给 `ali-oss`，不手写

- 与 CLI 同款 SDK（`ali-oss ^6.23.0`，已在 lockfile 里）、同一个桶。签名算法版本的演进由 SDK 承担。
- 手写 V1 签名只有二十来行，但对象存储在推 V4 签名，新桶对 V1 的支持不确定。网关里不该留这种隐患。
- 代价是镜像多一棵依赖树。`@types/ali-oss` 只在开发期。
- 签名器包一层最小接口，做法同 CLI 的 `OssClient`：单测注入假实现，不连真实 SDK，也不发网络请求。
- 实现时核实（6.23.0 源码）：`signatureUrl` 标着 `@deprecated will be deprecated in 7.x`，后继是 `signatureUrlV4`。这正好是包一层接口的价值：以后切换只改签名器一处。另外 SDK 自己取当前时间并四舍五入到秒，`expiresAt` 必须从签名地址的 `Expires` 参数反推，两边各算会差一秒。
- SDK 用动态 `import` 加载，只在配置了对象存储时才执行：没配置的部署升级镜像后连这个 SDK 都不会加载。

### 6. 对象路径 `u/{scope}/{yyyy}/{MM}/{uuid}.{ext}`

- 路径全由网关决定，调用方插不进任何路径片段。上传走**独立的上传桶**（2026-12-21 用户定：`lf-app-oss`），与打包产物桶 `lf-frontend` 彻底隔离——产物在哪个桶、叫什么名字，上传都碰不到。
- `u/` 前缀保留为桶内的目录约定，RAM 授权也只授这个桶的 `u/*`，双保险各管一段。
- `scope` 只用于归档和排查，校验格式（小写字母、数字、`-`、`_`，字母或数字开头，不超过 32 位），不查接入配置。查库会多一次 I/O 和一种失败模式，换来的约束很小。
- 扩展名由类型映射，不取用户的文件名。

### 7. 无状态：不记账，不做 `complete`

受信调用方的孤儿文件风险低。记账需要新表和写路径，等真有清理或配额需求再加，到时前端网关手里有平台库的写权限。

### 8. 对象存储密钥全有或全无，未配置即功能关闭

- 生产在跑。如果把这组设成必填，升级镜像就变成「必须先配好对象存储，页面服务才能启动」。
- 四项密钥（`OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEYID`、`OSS_ACCESS_KEYSECRET`）全部未配置：网关照常启动，`POST /common/upload` 在令牌校验通过后返回 `code: 503`。
- 只配了一部分：明显的配置失误，启动失败并列出缺的项，沿用「一次列出所有问题」的风格。
- 变量名复用：四项密钥与 CLI 同名（作用对象不同：CLI 那四项在发布者本机指向产物桶，网关这四项在服务器指向上传桶）。
- 读取地址基址用独立的可选变量 `UPLOAD_OSS_BASE_URL`，没配时 `readUrl` 用 `putUrl` 的主机名（桶的默认域名）。曾经计划复用后端网关的 `OSS_BASE_URL`，实现时发现两网关共用一份 `.env` 且那个变量指向产物桶——上传独立成桶后两者天然解耦，`OSS_BASE_URL` 归后端网关，前端网关不碰它。
- 同名不同值：服务器上给网关配的是权限收窄的 RAM 密钥，发布者本机 `.env` 里的是发布密钥。

### 9. 保留路径加入 `/common*`

页面入口的 `isReservedPath` 现在只认 `/health`、`/routers`。不加的话，页面域名下的 `GET /common/x` 会被当成页面请求去找 app。

### 10. 文档约定的反转

README 的「网关不持有对象存储的密钥」改为：网关持有一把只授 `u/*` 前缀写入的签名密钥，不持有能读写发布产物的密钥。原约定想保的事（发布产物不受网关影响）仍然成立，靠 RAM 授权范围来保证，而不是靠「不持有密钥」。

## Risks / Trade-offs

- [`UPLOAD_TOKEN` 被放进公开页面的打包产物] → 它只代表「往 `u/*` 写」，并且受类型白名单约束，root 令牌不因此暴露；泄露后单独轮换它，不影响发布方。文档写明它只给受信页面和工具用。
- [`PUT` 限不了文件大小] → 一张券只能写一个对象路径，600 秒后失效；要堆量就得反复申请新券，而申请新券要令牌。桶上开容量告警。需要硬限时按决策 4 切换表单上传，接口的响应结构不变。
- [RAM 授权配宽了，密钥泄露能覆盖别的对象] → 上传在独立桶里，产物桶根本不在授权范围内；上线清单写明只授 `acs:oss:*:*:<上传桶>/u/*` 的 `oss:PutObject`；验收时故意往 `u/` 之外写一次，必须被拒。
- [全局守卫挡住了某个该公开的接口] → 目前只有健康探针需要公开，标 `@Public()`；e2e 回归覆盖 health 三个端点和页面入口。
- [`ali-oss` 的依赖树在 alpine 上出问题] → 镜像构建、启动、签发单测三道关卡；SDK 只在签发路径上被加载。
- [过期拒绝、类型不符拒绝是对象存储的行为，本仓测不到] → 验收任务用 curl 实测三种拒绝场景。
- [页面域名上 `/common/*` 仍然可达] → 有令牌保护；收编到 admin 域名是后续 change。

## Migration Plan

1. 代码、单测、e2e（本地）。
2. 仓库内的配置与文档：compose 透传、`.env.example`、`deploy/nginx.conf.example` 的 admin vhost、README。
3. 阿里云：新建 RAM 用户，只授 `u/*` 前缀的 `oss:PutObject`，创建 AccessKey；给桶配 CORS 规则。
4. 服务器：确认 `admin.lightfish.top` 的 DNS 和证书；nginx 加 vhost 转 3000；`.env` 补四项对象存储密钥变量和 `UPLOAD_TOKEN`（`OSS_BASE_URL` 后端网关已经配过的话不用动）；重建前端网关。
5. 验收：无令牌 → `code: 401`；`UPLOAD_TOKEN` 调 `/routers/*` → `code: 401`；申请凭证 → `PUT` 真实文件 → `readUrl` 能读；往产物前缀写被拒；过期券、类型不符被拒。

步骤 1、2 可以先上：对象存储未配置时接口返回 503，其余行为与现在一致。之后再做 3 到 5。

回滚：从 `.env` 去掉对象存储变量并重启，上传功能关闭，其他不变。全局守卫保留——它的行为与现在等价。要彻底回退就回滚镜像到上一版；已上传的对象留在 `u/` 下，不受影响。

## Open Questions

- `admin.lightfish.top` 的 DNS 记录和证书是否已被泛域名 `*.lightfish.top` 覆盖？只影响上线清单里要不要多一步，不影响代码和任务拆分。
