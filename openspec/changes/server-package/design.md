# Design

## Context

动机见 proposal.md。与做法相关的现状（均已在源码层面核实）：

- `lightfish/server`（npm `@lightfish/server@0.0.25`）是单包：`src/shared/`（`buildHonoApp` / `serveApp` / `createHonoApp` / `ServerError` / 类型）、`src/commands/`（CLI：init / dev / build / db）、`src/plugin/`（Vite 插件）、`src/api/`（浏览器端 apiRequest）、`src/skills/`（路由约定 SKILL.md，随包分发）。构建用 tsup，`files: dist`，`prepublishOnly: npm run build`。
- `src/commands/shared/config.ts` 的 `getDatabaseUrl()` 在 `DATABASE_URL` 未设置时返回一个内嵌的公网连接串（真实密码），经 `defineConfig` 进入所有 app，被 CLI db 命令与 dev 命令消费；该字符串已随 0.0.25 发布到 npm。
- `src/commands/build.ts` 的 `EXTERNAL_PACKAGES = ['drizzle-orm', 'pg', 'drizzle-orm/*', 'pg/*', '@lightfish/server']`；后端网关沙箱的 `SANDBOX_MODULES = ['drizzle-orm', '@lightfish/server']` + `ALLOWED_BUILTINS = ['path','crypto','util','stream','buffer']`。`pg` 在两边不同是有意的（见决策 5）。
- `buildHonoApp` 的三个已知限制：CORS 写死 `origin: '*'`；连接池创建后不外露；`/api/{app}/{version}` 用裸 `split('/')` 解析。它的消费方有三条：后端网关、Vite 插件（`buildHonoApp` 中间件挂载）、CLI dev（`createHonoApp` 独立端口）。
- 后端网关（`apps/backend-gateway`）目前依赖 `@lightfish/server@^0.0.25`，只为 `shared` 入口；其沙箱执行器 `buildWhitelistedRequire` 是网关自己的代码，具备做模块 ID 映射的条件。租户产物里的运行时引用只有 `@lightfish/server` 根路径（类型导入，构建时擦除）和 `@lightfish/server/shared`。
- 本仓库已有 `packages/registry` 的先例：workspace 包以构建后的 `dist` 被消费、`typeorm` 同范围声明保证单副本。pnpm 对 peer 声明的工作区包可能有安装期副本行为（extract-registry 时未实测的判断），当时用「普通依赖 + 版本范围一致」绕开。

## Goals / Non-Goals

**Goals:**

- 发布物永远不含凭据；数据库地址解析严格化（config > env > 报错）。
- 运行时契约（骨架、错误类、契约清单）入仓为 `packages/server-shared`，网关运行时只依赖它，工具链退出网关镜像。
- 工具链 `packages/server` 保持 npm `@lightfish/server` 的对外契约：CLI 命令、`/shared`、`/plugin`、`/api` 导出、SKILL.md 分发，app 代码零改造。
- 骨架三缺口修复，三条消费路径行为对齐。
- 网关 OSS 403 与产物缺失区分。

**Non-Goals:**

- 不改 app 的产物格式、路由约定（除 SKILL.md 补一段流式说明）。
- 不动 frontend-gateway、`packages/registry`。
- 不做 fallback 的替代方案（localhost 默认值、init 脚手架 compose 均已否决）——解析严格化，未配置就报错。
- 不引入 CI 自动发布；发布仍是手动 `pnpm publish`。
- 不改 worker 线程隔离（独立的后续 change）。

## Decisions

### 1. 拆包布局

```
packages/
  server-shared/            npm: @lightfish/server-shared（新，0.1.0 首发）
    src/
      honoServer.ts         buildHonoApp / BuildAppConfig / BuiltApp
      serve.ts              serveApp
      createHonoApp.ts      createHonoApp
      errors.ts             ServerError / isServerError
      contract.ts           BUILD_EXTERNALS / SANDBOX_MODULES / ALLOWED_BUILTINS / SANDBOX_REQUIRE_MAP
      types.ts              AppEnv / RouteModule / RouteHandler / ContextWithDb
      index.ts
    依赖：hono、@hono/node-server、drizzle-orm、pg（后三者见决策 4a）
    tsup 构建为 CJS（与现包 shared 产物形态一致，网关是 CJS 运行时）

  server/                   npm: @lightfish/server（0.0.26）
    其余源码整体迁入：cli / commands / plugin / api / skills / types
    src/shared/ → 变成转发层（re-export @lightfish/server-shared），/shared 子导出对外不变
    依赖：@lightfish/server-shared + 原工具链依赖
    peerDependencies：drizzle-orm、pg（保持）
```

`/shared` 转发是 app 零改造的关键：app 里 `import { ServerError } from '@lightfish/server/shared'` 经转发拿到的是同一个 shared 实现。

备选：不拆、网关依赖整包（否决——镜像背工具链）；拆成三个（shared 再分类型包，否决——过度设计）。

### 2. 凭据清除与严格解析

`getDatabaseUrl()` 重写为 `resolveDatabaseUrl(config)`：

1. 配置文件显式 `databaseUrl`（`Config` 类型已有该可选字段）；
2. `process.env.DATABASE_URL`；
3. 都没有 → 抛错，消息指明配置方式（`lightfish-server.config.js` 的 `databaseUrl` 或 `.env` 的 `DATABASE_URL`），**不含任何示例地址**。

迁移动作：现依赖 fallback 的 app 各补一行 `.env`。已知哪些 app 受影响由使用者盘点（所有用 `lightfish-server` 的 app 仓库）；升级到 0.0.26 后第一次跑 db/dev 命令即会暴露，报错即文档。

### 3. 骨架三缺口

- **CORS**：`BuildAppConfig` 增加 `cors?: { origin?: string }`，默认 `origin: '*'`（三消费路径现行为不变）；后端网关暂不传，保持现状。
- **连接池外露**：`BuiltApp` 增加 `pool: Pool | null`（getter 形式或直接字段）。后端网关的 `/health/ready` 可改用业务池探测——但网关已有注册表 DataSource 探测且行为有主 spec（gateway-health）背书，本 change 不改网关 health 行为，只让能力具备，留给后续消化。
- **路径解析校验**：骨架内把 `split('/')` 的结果过一遍与网关 `dynamicRouteExecutor` 相同的正则（appName `[A-Za-z0-9._-]+`、version `latest|纯数字`），不合法抛 `ServerError(..., 400)`。网关 executor 里的校验保留（双保险，网关主 spec 已背书）；CLI dev 与 Vite 插件路径因此获得与线上一致的行为。

三条消费路径的回归方式：网关现有 57 单测 + 7 e2e；Vite 插件与 CLI dev 用一个最小 fixture app 冒烟（起 dev、curl 一个路由、改路由文件验证 HMR 仍在）。

### 4. server-shared 的 drizzle / pg 是 dependencies，不是 peerDependencies

初稿按 npm 惯例声明为 peer，实现时被容器运行时证伪：`server-shared` 的 `dist` 在**自己的目录**里 `require('drizzle-orm/node-postgres')`（创建骨架连接池），pnpm 隔离布局下 peer 依赖不会出现在它的 `node_modules`，向上查找也到不了网关的依赖目录 → 运行时 `MODULE_NOT_FOUND`。对运行时进程来说它是真实依赖，故改为 dependencies（范围与网关对齐 `^0.45.2` / `^8.20.0`，pnpm 去重后仍是单副本、同一实例）。npm 消费方（app 安装 CLI）同样由它带上 drizzle/pg，范围重叠时与 app 自有的去重。

备选：peer + 根 package.json 兜底声明（否决——依赖根声明这种隐式约定，出问题难定位）。

### 5. 契约清单与 require 映射

`server-shared/contract.ts` 导出：

```ts
BUILD_EXTERNALS = ['drizzle-orm', 'pg', '@lightfish/server'];   // build.ts 用；子路径模式由调用方展开成 'drizzle-orm/*' 等
SANDBOX_MODULES = ['drizzle-orm', '@lightfish/server'];         // 网关 require 白名单；不含 pg（有意）
ALLOWED_BUILTINS = ['path', 'crypto', 'util', 'stream', 'buffer'];
SANDBOX_REQUIRE_MAP: Record<string, string> = {
  '@lightfish/server': '@lightfish/server-shared',
  '@lightfish/server/shared': '@lightfish/server-shared',
};
```

`pg` 两边不同的理由要写进 contract.ts 注释：构建标 external 避免 esbuild 打包原生依赖；沙箱不放行是租户不该自建连接池——租户直接 import pg 时构建产物留下裸 `require('pg')`，运行时被沙箱以清晰报错拒绝。

`build.ts`：`external` 由 `BUILD_EXTERNALS` 展开子路径模式生成。网关执行器：白名单判断用 `SANDBOX_MODULES`/`ALLOWED_BUILTINS`，命中 `SANDBOX_REQUIRE_MAP` 的 ID 直接返回宿主侧 `require('@lightfish/server-shared')`。映射只覆盖根与 `/shared`——其余子路径（如 `/api`，浏览器侧）不在沙箱出现，落白名单拒绝即可。

### 6. 网关依赖切换

`apps/backend-gateway/package.json`：删 `@lightfish/server`，加 `@lightfish/server-shared: workspace:*`；`drizzle-orm ^0.45.2`、`pg` 范围与两个 server 包对齐，保证 drizzle/pg 单副本（extract-registry 的既定做法，e2e 启动作守卫）。Dockerfile 无需新动作：`pnpm install --frozen-lockfile` 自动随清单变化，运行阶段不再出现工具链依赖（用 `ls node_modules/.pnpm | grep esbuild` 验证为空）。

### 7. OSS 403

`assets/oss.ts`：`fetchText` 对 403 抛 `StorageAccessDeniedError`（新错误类，消息含 URL 与「权限/签名」提示）。`AssetStore` 不把它当 `ManifestNotFoundError`（现有实现已如此——负缓存只挂 ManifestNotFound，本条是把行为从「恰好如此」变成「有类型契约 + 单测」），dispatch 保持 500 脱敏路径，但日志错误信息可区分。

### 8. 发布流程

顺序：`server-shared` 先发（0.1.0），`server` 后发（0.0.26，依赖 `@lightfish/server-shared@^0.1.0`）。两者 `prepublishOnly` 构建；发布命令 `pnpm publish --filter <包名> --no-git-checks`（workspace 内 tag 校验不适用）。发布前跑一次发布物凭据检查（tasks 里给出 grep 命令，对应 server-toolchain 的场景）。npm 账号操作由使用者执行。

### 9. 前置：凭据轮换（非代码）

代码改造完成、发布 0.0.26 之前，使用者必须完成：`ALTER USER` 轮换该库密码；收回 54329 公网端口（firewall 白名单或改监听）。npm 历史版本不可删，轮换是旧凭据作废的唯一手段。tasks 第 0 组按可验证步骤列出。

## Risks / Trade-offs

- [三条消费路径行为回归] → 网关 57+7 测试全量跑；Vite 插件与 CLI dev 用 fixture app 冒烟；CORS 默认值保持现行为。
- [require 映射遗漏租户实际使用的子路径] → 盘点现有 app 产物的 require（build 产物 grep `@lightfish/server`），映射覆盖根 + `/shared`；其余落白名单拒绝，报错信息含被拒 ID，发现遗漏补映射即可。
- [peer 单副本被破坏（pnpm 注入副本）] → drizzle/pg 范围全部对齐；验证命令列进 tasks（`.pnpm` 目录只出现一个版本目录）。
- [app 升级 0.0.26 后 db/dev 命令开始报错] → 这是有意行为；报错信息即迁移指引；README 不涉及（工具链文档在包内 SKILL.md），发布说明（npm changelog）写明。
- [镜像体积验证依赖依赖树] → tasks 给出 `ls node_modules/.pnpm` 断言 esbuild / drizzle-kit / tsx 不在网关运行时依赖树。
- 权衡：两包发布增加一次手动操作；转发层多一跳（dist 内 require('@lightfish/server-shared')）。

## Migration Plan

1. 第 0 组（凭据轮换）完成后才开始第 6 组（发布）；代码组（1–5）可与轮换并行开发，但 0.0.26 发布前必须确认轮换已完成。
2. 仓库内验证顺序：`pnpm typecheck` → `pnpm test`（前端）→ `pnpm test:backend`（后端）→ 三消费路径冒烟 → 镜像构建与体积/依赖树检查。
3. 发布后迁移：app 仓库升级 `@lightfish/server@^0.0.26`，各自补 `.env` 的 `DATABASE_URL`（新凭据）。
4. 回滚：代码回退提交即可；已发布的 npm 版本不撤（历史不可变），靠轮换兜底。

## Open Questions

无——fallback 替代方案已否决、拆包已确认、契约清单形态已定（两条清单 + pg 差异注释）。
