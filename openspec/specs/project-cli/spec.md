# project-cli Specification

## Purpose

面向应用项目的脚手架与发布 CLI（`create-lightfish` / `lightfish`）：一键创建平台形态的 React Vite 全栈项目，并在终端/CI 场景完成「构建 → OSS 上传 → 带鉴权登记发布」的完整链路。它与 golive 桌面端共用平台 `/routers/*` 发布契约，是同一契约的命令行通道。

## Requirements

### Requirement: 脚手架创建全栈项目

`create-lightfish <name>`（与 `lightfish create` 同一套流程）从内置模板生成可直接使用的 React Vite 全栈项目：模板的 `@lightfish/server` 跟随最新版本（`latest`，工具链迭代不锁模板）；生成的 `lightfish-server.config.js` 只包含 `apiDir` 与 `appName`，不含 `databaseUrl`（发布时的线上库连接由发布客户端注入，项目内不得预设以免覆盖）；项目内提供 `.env.example`（本地开发与发布两段式连接串契约）与发布命令（`pnpm release`），项目内文档提供连接串指引（本地开发指向开发库、发布迁移指向线上库）。

#### Scenario: 新建项目开箱可用

- **WHEN** 用户执行 `pnpm create lightfish my-app` 并安装依赖
- **THEN** 生成的项目依赖可正常安装，`@lightfish/server` 解析到当前最新版本，不含已作废的兜底行为

#### Scenario: 配置文件不预设 databaseUrl

- **WHEN** 查看生成的 `lightfish-server.config.js`
- **THEN** 其中只有 `apiDir` 与 `appName`，没有 `databaseUrl` 键，且文档说明发布时的线上库连接由发布客户端注入

### Requirement: lightfish publish 带鉴权登记

publish 流程（构建 → OSS 上传 → 登记发布）的登记请求必须携带 `Authorization: Bearer ${ADMIN_TOKEN}`；未配置 `ADMIN_TOKEN` 时在发起登记请求之前明确报错，指明缺失项与配置方式。上传与登记的既有语义不变：部分上传失败不发起登记；登记响应校验 `success === true`。

#### Scenario: 带令牌登记成功

- **WHEN** 环境变量配置齐全时执行 `lightfish publish`
- **THEN** 完成构建与 OSS 上传后向 `DEPLOY_API_URL` 发起登记，请求头携带 Bearer 令牌，响应 `success === true` 视为发布完成

#### Scenario: 缺令牌时提前失败

- **WHEN** 未配置 `ADMIN_TOKEN` 时执行 `lightfish publish`
- **THEN** 不发起登记请求，报错信息指明缺失的是管理令牌及其配置方式

### Requirement: 环境变量契约与兼容别名

publish 的环境变量契约分本地与发布两段：`OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEYID`、`OSS_ACCESS_KEYSECRET`（正确拼写）与兼容别名 `OSS_ACCESS_KEYSECRECT`（二者配置其一即视为已提供）、`ADMIN_TOKEN`、`DEPLOY_API_URL` 属发布段；检测到 server 配置的项目另需 `DEPLOY_DATABASE_URL`（发布迁移的目标库，即线上库——本地开发的 `DATABASE_URL`（开发库）与发布无关）。`DEPLOY_API_URL` 必须指向平台前端网关的管理接口（`api.*` 数据网关上不存在 `/routers/*`）。缺失项在报错中一次性全部列出，且严格校验发生在构建之前。

#### Scenario: 新旧拼法均可通过校验

- **WHEN** 只配置了 `OSS_ACCESS_KEYSECRET`，或只配置了 `OSS_ACCESS_KEYSECRECT`
- **THEN** AccessKey Secret 视为已提供，校验通过

#### Scenario: 缺失项一次性列出

- **WHEN** 多个必需环境变量缺失时执行 publish
- **THEN** 报错一次性列出全部缺失的变量名与配置位置提示

#### Scenario: 本地开发库不参与发布校验

- **WHEN** 项目 `.env` 只配置了本地开发的 `DATABASE_URL`（开发库）而未配置 `DEPLOY_DATABASE_URL`，且项目含 server
- **THEN** 发布校验失败并列出 `DEPLOY_DATABASE_URL`，本地开发的连接串不能充当发布迁移目标
