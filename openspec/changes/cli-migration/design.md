# Design

## Context

`cli-monorepo`（`Github_Pro/lightfish` 下，独立 git 仓）持有三个 npm 包与一个内置模板：

- `@lightfish/cli@0.0.8`：`create-lightfish` / `lightfish create|build|publish`，约 2.2k 行 TS，vitest 单测齐全；模板为 bundled 副本 + git 兜底（`sync:template` 从兄弟目录 `template-vite-server` 同步）
- `@lightfish/react-model@0.0.1`（~2 行）、`@lightfish/router@0.0.1`（~300 行，含测试）：前端运行时库，被模板、全部存量 app、golive 桌面端消费
- 平台仓已有同类先例：`packages/server` 的迁移与 OTP 发布流程；工作区、根脚本、`publishConfig.access: public` 均为现成模式

当前断点（迁移后第一次发包前必须修）：模板钉 `@lightfish/server ^0.0.25`（兜底串已作废）；`notifyDeploy` 无 `Authorization`（新平台必 401）；env 变量 `OSS_ACCESS_KEYSECRECT` 拼写错误（为兼容旧 CI 保留）。

## Goals / Non-Goals

**Goals:**

- 三个包源码整体入仓，workspace/脚本接线，`pnpm build / test / typecheck` 全绿
- 修断点：模板升 `^0.0.28` + 连接串指引；publish 带鉴权；secret 拼写别名
- 从本仓发 `@lightfish/cli@0.1.0`；旧仓库归档标记

**Non-Goals:**

- 不收敛 CLI 与 golive 的实现代码（契约以平台 `/routers/*` + Bearer 为准，类型收敛留后续）
- 不改 `react-model` / `router` 的行为（纯搬迁，npm 不重发）
- 不搬 git 历史（沿用 server-package 先例：纯源码迁移）
- 不新增模板（仍只支持 react-vite）

## Decisions

### 1. 三个包全搬，react-model / router 行为零变更

`packages/cli`、`packages/react-model`、`packages/router`。运行时两包是平台的前端运行时契约（与 server-shared 的后端侧对称），被模板、全部存量 app、golive 消费——留在外面就是半拉子迁移。搬入后 npm 上**不重发**（0.0.1 持续有效；构建来源变化对 npm 不可见）。替代方案（只搬 cli）被否：运行时包留在旧仓，「平台 = 单一工具链来源」的目标只完成一半。

### 2. 搬家期间的双源消歧：以平台仓为唯一发包源

迁移窗口内旧仓仍在、git 历史仍在。规则一条：**`@lightfish/cli@0.1.0` 起只从平台仓发布**；旧仓 README 挂迁移说明并建议不再从它发包。不做发版冻结等重流程——cli 包的发布频率低（历史上 0.0.x 共 8 版）。

### 3. publish 鉴权：env 注入 `ADMIN_TOKEN`，登记头加 Bearer

与 golive v0.2.0 同款方案：`getRequiredEnvNames` 在 notify 场景加入 `ADMIN_TOKEN`（缺失 → 发布前报错，不发登记请求）；`notifyDeploy` 请求头加 `Authorization: Bearer ${ADMIN_TOKEN}`。`DEPLOY_API_URL` 文档写明指向**前端网关**管理接口（实测 `api.*` 数据网关上 `/routers/*` 是 404）。替代方案（复用 golive 的代码）被否：跨仓依赖得不偿失，契约以平台为准各自实现，量小（~20 行）。

### 4. secret 拼写别名：新拼法为主，旧拼法兼容

`resolvePublishEnv` 的 Secret 取值顺序：`OSS_ACCESS_KEYSECRET` ?? `OSS_ACCESS_KEYSECRECT`；必需项校验「二者其一即视为已提供」。旧 `.env` 与存量 CI 不破坏，新文档只写正确拼法。

### 5. 模板升级与连接串指引

模板 `devDependencies` 的 `@lightfish/server` 升 `^0.0.28`；模板 `lightfish-server.config.js` 保持只有 `apiDir` + `appName`（**不加 databaseUrl**——0.0.28 解析顺序 config > env，config 里写了会压过发布客户端注入的线上库，正是 app-checkin 事故的镜像）；模板 README 加一段「本地开发连开发库（shell env 或 `lightfish-server dev` 引导）、发布迁移目标由发布客户端注入」。`sync:template` 的 `TEMPLATE_SOURCE_DIR` 默认值随新布局调整（不再假设兄弟目录），脚本保留。

### 6. 入仓接线

`packages/*` 三包 package.json 保持独立名字与版本（cli 0.0.8 → 发版时 0.1.0；运行时两包 0.1.0 暂不动）；`tsup` 构建、vitest 测试、`prepublishOnly: build` 照搬；平台仓 `pnpm-workspace.yaml` 已按 `packages/*` 通配，预计零改动；根脚本视需要补 `--filter` 聚合（test/typecheck 已是 `-r` 递归则不改）。`.pnpm-store`、`node_modules`、`.DS_Store` 等本地产物不搬。

### 7. 模板 v2 聚合：发布链路收进项目（用户确认，2026-12-16）

模板与 app-checkin 生产配置对齐 + 发布工具入项目：

- `devDependencies` 增加 `@lightfish/cli: ^0.1.0`（发布命令随项目，团队/CI 无需全局安装；^0.1.0 对 0.1.x 修复自流，契约破坏走 0.2.0 且模板同步更新）
- `scripts` 增加 `publish` / `publish:dry` / `db:push` / `build:server`
- 新增 `.env.example`：本地开发（DATABASE_URL 开发库）与发布（OSS 四件套 + ADMIN_TOKEN + DEPLOY_API_URL + 线上库）两段式全契约
- `vite.config` base 解析对齐 app-checkin：`GOLIVE_ASSET_BASE ?? VITE_BASE_URL`——发布 base 本就由 publish 自动注入，此改动只是优先级健壮性；本地 dev 零配置（`injectRouterAppConfigDev` + `apiServerPlugin` 已在位）

用户体验收敛为三步：create → `cp .env.example .env` 填值 → `pnpm dev` / `pnpm publish`。

### 8. 版本策略：server=latest、cli=^0.1.0（用户确认，2026-12-16）

根因：`^0.0.28` 在 0.0.x 线上是实质锁死（caret 对 0.0.x 不放行任何更新），一次工具链发版拖着「改模板+刷锁+发 CLI+存量手改」四次动作。

- 模板内 `@lightfish/server: latest`——工具链运行时迭代频繁且独立发版，latest 让模板永不被拖着走；首装版本由解析结果决定（模板**不带锁文件**：latest 策略下锁文件必然过期，首装即最新解析）
- 模板内 `@lightfish/cli: ^0.1.0`——cli 与模板同包同节奏发布，0.1.x 修复自动流到新项目；契约破坏 = 0.2.0 且模板同 commit 更新
- `react-model` / `router`（^0.0.1）暂不动：几乎不变更；将来 server 正式化 1.0 时一起治理（server-shared 同治）
- 存量项目升级不受本次影响（它们各自的 range 是自己的事，SKILL.md 指引 `pnpm up`）

### 9. 模板单源确立：删 sync:template / repo 字段 / --remote（用户确认，2026-12-16）

原设计是「源仓库 template-vite-server → sync:template 同步 → 内置副本」三方结构，但源仓库已从本机消失，内置副本成为事实唯一来源。确立：**内置副本 = 唯一模板来源**，直接编辑 `templates/<id>` 并随 cli 版本发布。

- 删 `scripts/sync-template.mjs` 与 `sync:template` 脚本
- `TemplateEntry` 删 `repo` 字段；`resolveTemplate` 删 remote/git 分支，副本缺失直接报错指引重装（不静默降级到可能过时的远程副本）
- 两个入口删 `--remote` 选项
- GitHub 上旧仓 `QGtiger/template-vite-server` 内容已过时（0.0.25 时代），留作历史不删，不再被引用

## Risks / Trade-offs

- [双仓并存期误从旧仓发包] → 旧仓 README 第一行挂迁移说明；平台仓发 0.1.0 后旧仓 tagged 归档
- [模板升级破坏既有用法] → 0.0.28 对模板项目的可见变化只有「必须显式给连接串」；模板 README 指引到位即可，存量 app 不受影响（它们已各自处理）
- [SECRECT 兼容别名引入静默双源] → 校验只在「两者都缺」时报错，取值有固定优先级（新拼法优先），文档只宣传新拼法
- [搬入的 vitest 版本与平台仓不一致] → 各包自带 devDependencies（pnpm 隔离），不强行统一版本
- [golive 与 CLI 契约再分叉] → 本次只对齐鉴权与主机文档；真正收敛（共享类型）留给后续 change

## Migration Plan

Phase 1 纯迁移 → Phase 2 断点修复 → Phase 3 发 `@lightfish/cli@0.1.0` + 旧仓归档标记。回滚：迁移是纯新增（平台仓不动既有代码），任一阶段失败删掉对应 `packages/*` 目录即回原状；npm 上 0.1.0 若有问题可 deprecate 回退指引到 0.0.8。

## Open Questions

（无——三包全搬、publish 保留、模板升级同 change，均已在探索阶段与用户确认。）
