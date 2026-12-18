# server-toolchain Specification

## Purpose

定义 `@lightfish/server` 工具链的配置解析与凭据契约：数据库地址从哪里来、未配置时的行为，以及发布物中绝对不允许出现的东西。这条契约存在的直接原因是历史版本曾把带公网 IP 和密码的连接串内嵌进 npm 发布物，必须用行为契约堵死这类回归。

## Requirements

### Requirement: 数据库连接配置解析

工具链（CLI 各命令、Vite 插件）解析数据库连接串的顺序为：配置文件里显式声明的 `databaseUrl` 优先，其次项目 `.env` 文件中的 `DATABASE_URL`，再次 `DATABASE_URL` 环境变量；三者都没有时命令以明确的错误退出，错误信息引导使用者去配置，且**不得包含任何默认连接地址**。此契约没有例外路径——发布物中不存在「开箱即连」的缺省数据库。

项目 `.env` 文件（命令执行目录）由 CLI 与 Vite 插件入口**自动加载**，加载为非覆盖式：只填充 `process.env` 中尚不存在的键，已存在的 shell/注入环境变量（如发布客户端注入的线上库）优先级不变。用户无需 shell 导出或额外依赖即可让 `.env` 生效。

#### Scenario: 配置文件显式声明优先生效

- **WHEN** 应用的 `lightfish-server.config.js` 通过 `defineConfig` 声明了 `databaseUrl`，同时环境变量 `DATABASE_URL` 也已设置
- **THEN** CLI 与 dev 命令使用配置文件声明的地址

#### Scenario: 只配置 .env 时本地开发可用

- **WHEN** 项目仅在 `.env` 中配置 `DATABASE_URL`（开发库），未在 config 中声明 `databaseUrl`
- **THEN** `lightfish-server dev`（Vite 插件）与 `lightfish-server db push` 正常解析到开发库连接串并启动/执行

#### Scenario: 发布注入优先于项目 .env

- **WHEN** 发布客户端向构建子进程注入 `DATABASE_URL`（线上库），且项目 `.env` 中配置了开发库
- **THEN** 构建与迁移使用注入的线上库连接串，项目 `.env` 的开发库值不被采用

#### Scenario: 未配置时明确报错

- **WHEN** 配置文件未声明 `databaseUrl`、项目 `.env` 与 `DATABASE_URL` 环境变量均未提供连接串，执行 `lightfish-server db push` 或 `lightfish-server dev`
- **THEN** 命令以非零退出码结束，错误信息说明需要配置数据库连接并指向配置方式（config 字段或 `.env`），输出中不含任何具体连接地址

#### Scenario: 环境变量生效

- **WHEN** 配置文件未声明 `databaseUrl`，环境变量 `DATABASE_URL` 已设置（shell 导出或 `.env` 提供均可）
- **THEN** CLI 与 dev 命令使用该环境变量的值

### Requirement: 发布物不含内嵌凭据

npm 发布物（构建产物与随包文件）中不得包含任何数据库连接串、密码、内网或公网主机地址等凭据信息。数据库连接来源只能是使用者自己的配置文件或环境变量。

#### Scenario: 构建产物中不存在连接串

- **WHEN** 对将要发布的 `dist/` 产物与随包文件执行连接串特征（`postgres://`、主机地址、密码片段）检查
- **THEN** 无任何匹配；发现匹配时发布流程以失败告终
