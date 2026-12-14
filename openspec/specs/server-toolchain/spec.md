# server-toolchain Specification

## Purpose

定义 `@lightfish/server` 工具链的配置解析与凭据契约：数据库地址从哪里来、未配置时的行为，以及发布物中绝对不允许出现的东西。这条契约存在的直接原因是历史版本曾把带公网 IP 和密码的连接串内嵌进 npm 发布物，必须用行为契约堵死这类回归。

## Requirements

### Requirement: 数据库连接配置解析

工具链（CLI db 命令、dev 命令）解析数据库连接串的顺序为：配置文件里显式声明的 `databaseUrl` 优先，其次 `DATABASE_URL` 环境变量；两者都没有时命令以明确的错误退出，错误信息引导使用者去配置，且**不得包含任何默认连接地址**。此契约没有例外路径——发布物中不存在「开箱即连」的缺省数据库。

#### Scenario: 配置文件显式声明优先生效

- **WHEN** 应用的 `lightfish-server.config.js` 通过 `defineConfig` 声明了 `databaseUrl`，同时环境变量 `DATABASE_URL` 也已设置
- **THEN** CLI 与 dev 命令使用配置文件声明的地址

#### Scenario: 未配置时明确报错

- **WHEN** 配置文件未声明 `databaseUrl` 且未设置 `DATABASE_URL` 环境变量，执行 `lightfish-server db push` 或 `lightfish-server dev`
- **THEN** 命令以非零退出码结束，错误信息说明需要配置数据库连接并指向配置方式，输出中不含任何具体连接地址

#### Scenario: 环境变量生效

- **WHEN** 配置文件未声明 `databaseUrl`，环境变量 `DATABASE_URL` 已设置
- **THEN** CLI 与 dev 命令使用该环境变量的值

### Requirement: 发布物不含内嵌凭据

npm 发布物（构建产物与随包文件）中不得包含任何数据库连接串、密码、内网或公网主机地址等凭据信息。数据库连接来源只能是使用者自己的配置文件或环境变量。

#### Scenario: 构建产物中不存在连接串

- **WHEN** 对将要发布的 `dist/` 产物与随包文件执行连接串特征（`postgres://`、主机地址、密码片段）检查
- **THEN** 无任何匹配；发现匹配时发布流程以失败告终
