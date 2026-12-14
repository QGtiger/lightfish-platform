# Proposal

## Why

两件事促使这次迁移，一件紧急一件是还债：

1. **凭据泄漏（紧急）**：`@lightfish/server@0.0.25`（已发布 npm）的 dist 里内嵌了一个带真实密码和公网 IP 的 PostgreSQL 连接串——`lightfish-server.config.js` 缺省时静默连上它。npm 已发布版本不可删除，任何人都装得到这份凭据；根治靠轮换数据库凭据（本 change 的前置操作），代码侧则必须删掉这个 fallback 并保证发布物永远不含连接串。
2. **运行时契约在外部仓库**：后端网关依赖的 `buildHonoApp` 骨架、以及「构建 external 与沙箱 require 白名单」这份契约，源码都在另一个仓库，网关同仓演进只能靠发版；同时网关如果直接依赖整个工具链包，Docker 镜像会背上 esbuild / drizzle-kit / tsx 等纯构建依赖。把工具链源码移入本仓库（根 package.json 定位即「网关 + 工具链」）并拆出运行时契约包，一并解决。

## What Changes

- **拆包**：`@lightfish/server` 拆成两个 npm 包——新包 `@lightfish/server-shared`（运行时契约：`buildHonoApp`、`ServerError`、契约清单、类型；依赖仅 hono / @hono/node-server，drizzle / pg 保持 peer）+ `@lightfish/server`（CLI 工具链：init / dev / build / db / vite 插件 / api 客户端，依赖 shared，`/shared` 子导出转发使 app 代码零改造）。
- **凭据清除**：删除 `getDatabaseUrl` 的硬编码 fallback；数据库地址解析改为「config 文件显式 `databaseUrl` > `DATABASE_URL` 环境变量 > 报错引导」，无任何默认值。现有依赖 fallback 的 app 各补一行 `.env`（配轮换后的凭据）。
- **骨架四个缺口**（源码入仓后顺手修，三条消费路径——网关 / Vite 插件 / CLI dev——一起过）：CORS 可配置（默认保持 `origin: '*'` 现行为）、连接池可获取（健康检查与诊断用）、`/api/{app}/{version}` 解析加格式校验（替代裸 `split('/')`）。
- **契约清单单一来源**：`BUILD_EXTERNALS`、`SANDBOX_MODULES`、`ALLOWED_BUILTINS`、沙箱 require 映射表导出自 shared；工具链 `build.ts` 与后端网关沙箱执行器改为引用。网关沙箱按映射把 `@lightfish/server(/shared)` 解析到 `server-shared`，**网关运行时依赖只剩 `@lightfish/server-shared@workspace:*`，工具链退出网关镜像**。
- **网关 OSS 403 显式处理**：存储拒绝访问（如签名 URL 过期）与「产物不存在」区分开——不进负缓存、错误消息提示权限/签名，避免误导排障。
- **SKILL.md 路由约定补充**：流式 handler 必须尽早 `return new Response(stream)`，await 到流结束的写法会撞 handler 执行超时（10 秒 → 503）。
- **发布**：从 workspace 发布，`server-shared` 首发 0.1.0、`server` 发干净的 0.0.26。

没有 **BREAKING** 的部分：本仓库两个网关的对外行为不变（CORS 默认值保持、包络不变）。有迁移动作的部分：工具链升级到 0.0.26 后，依赖 fallback 的 app 需要补 `.env`（见 Impact）。

## Capabilities

### New Capabilities

- `server-toolchain`: 工具链的配置与凭据契约——数据库地址解析顺序、发布物不含内嵌凭据。

### Modified Capabilities

- `dynamic-execution`: 「产物获取路径约定」需求增加存储拒绝访问（403）的场景——与产物缺失区分，不进负缓存。

## Impact

- **新代码**：`packages/server-shared/`（从现包拆出）、`packages/server/`（现 `lightfish/server` 整体迁入并改造）。
- **网关改动**：`apps/backend-gateway` 依赖从 `@lightfish/server@^0.0.25` 换成 `@lightfish/platform-registry` 之外的 `@lightfish/server-shared@workspace:*`；沙箱执行器引用契约清单与 require 映射；`assets/oss.ts` 补 403 处理。镜像体积应明显下降（工具链依赖移出）。
- **工具链改动**：`build.ts` 的 external 改引契约清单；`config.ts` 删 fallback；`SKILL.md` 补流式约定。
- **发布**：npm 新增 `@lightfish/server-shared`；`@lightfish/server` 发 0.0.26（干净版）。需要你的 npm 账号操作。
- **app 迁移**：升级工具链后，之前依赖默认数据库的 app 各自补 `DATABASE_URL`（配合前置的凭据轮换）。
- **前置非代码操作（第 0 步，你手动）**：轮换该 PostgreSQL 的密码、收回 54329 公网端口——npm 历史版本里的旧凭据因此作废。
- **不涉及**：frontend-gateway、`packages/registry`、数据库表结构。
