# Proposal

## Why

平台的脚手架与发布 CLI（`@lightfish/cli`）和两个前端运行时包（`@lightfish/react-model`、`@lightfish/router`）目前住在平台仓库之外（`Github_Pro/lightfish/cli-monorepo`，独立 git 仓），与已在仓内的 `packages/server`（后端工具链）分居两岸。这带来三个现实问题：脚手架模板钉着 `@lightfish/server ^0.0.25`——今天新建的项目开箱就带已作废的兜底连接串，第一跑迁移就是 28P01（app-checkin 已踩过同款）；CLI 的 publish 登记请求不带 `Authorization`，对新平台必然 401；发布契约（信封解包、payload、鉴权）在 CLI 与 golive 桌面端各写一份，已分叉。平台仓库的身份就是「网关 + 工具链」，路线图早已排队此项，且其前置（server 进仓）已完成。

## What Changes

- **纯迁移**：`packages/cli`、`packages/react-model`、`packages/router` 三个包的源码（含内置模板与测试）从 cli-monorepo 复制进本仓库 `packages/` 下，接入 pnpm workspace 与根脚本；不搬 git 历史；npm 上**不重发**（`@lightfish/cli@0.0.8`、`react-model@0.0.1`、`router@0.0.1` 照旧有效）
- **修当前断点**（搬家后、第一次发包前）：
  - 模板 `@lightfish/server` 升 `^0.0.28`，模板内补「本地开发连开发库、发布迁移连线上库」的连接串指引（0.0.28 起严格解析：config > env > 报错）
  - `lightfish publish` 登记请求补 `Authorization: Bearer $ADMIN_TOKEN`；`DEPLOY_API_URL` 文档明确指向前端网关（`api.*` 是后端数据网关，没有 `/routers/*`）
  - 环境变量加正确拼写别名 `OSS_ACCESS_KEYSECRET`，旧拼法 `OSS_ACCESS_KEYSECRECT` 继续兼容
- **发布**：`@lightfish/cli 0.1.0` 从本仓库发出（沿用既定 OTP 流程）；react-model/router 无代码变更不重发
- **收尾**：旧仓库 README 挂「已迁移至 lightfish-platform」归档说明
- **不做**：发布契约的深度收敛（CLI 与 golive 共享类型/代码）留待后续；`create` 命令不支持非 react-vite 模板（现状即如此）

## Capabilities

### New Capabilities

- `project-cli`：面向应用项目的脚手架与发布 CLI 的行为契约——`create-lightfish` 产出什么（工具链版本、配置文件形态、连接串指引）、`lightfish build/publish` 的行为（构建检测、OSS 上传、带鉴权的发布登记、环境变量契约）

### Modified Capabilities

（无——本次不改动任何既有能力的运行时行为；`react-model`/`router` 为纯源码搬迁）

## Impact

- 本仓库新增 `packages/cli`、`packages/react-model`、`packages/router` 三个工作区包（约 2.2k 行 TS + 内置模板目录）；根 `package.json` 脚本与 `pnpm-workspace.yaml` 已按通配覆盖，预计无需改动
- npm 发布面：仅 `@lightfish/cli@0.1.0` 一个新版本（用户侧 `pnpm up` 即可）；`react-model`/`router` 的 0.0.1 持续有效
- 旧仓库 `Github_Pro/lightfish/cli-monorepo`：只读归档，不再从它发包
- 与 golive（v0.2.0 桌面端）的关系：两者并存，发布契约均以平台 `/routers/*` + Bearer 鉴权为准；契约收敛不在本次范围
- 风险承接：迁移期间旧仓与新仓并存，以「平台仓为准发 0.1.0」一条规则消除双源歧义
