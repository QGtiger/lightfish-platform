# Proposal

## Why

`@lightfish/server` 的错误提示让用户「在 config 的 databaseUrl 字段或 .env 的 DATABASE_URL 中设置」，但工具链（CLI 与 Vite 插件）**从不加载 `.env` 文件**——`.env` 里的 `DATABASE_URL` 没有任何消费方，按提示配置必然失败（app-docly 实锤：只配 `.env` 后 `pnpm dev` 起不来）。这同时是模板 `.env.example` 本地段形同虚设的根因。`dotenv ^9.0.2` 早已在该包依赖中（挂名未用），本次激活它。

## What Changes

- **CLI 入口**（`src/cli.ts`）：启动时加载项目 `.env`（cwd）——`dev` / `build` / `db push` / `migrate` 全部子命令自动获得连接串，`pnpm db:push` 场景不再需要 shell 环境变量
- **Vite 插件**（`src/plugin/vitePlugin.mts`）：`configureServer` 加载配置前加载项目 `.env`——覆盖用户直接运行 `vite`（不经 CLI）的场景
- **加载语义**：只填充 `process.env` 中**尚未存在**的键（dotenv 默认不覆盖）——发布客户端注入的线上库永远优先于项目 `.env` 里的开发库，安全零冲突
- **模板**：`.env.example` 本地段恢复 `DATABASE_URL`（开发库）说明——0.0.29 起它真实生效
- **发布**：`@lightfish/server@0.0.29`

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `server-toolchain`：数据库连接串解析新增「项目 `.env` 自动加载」作为 `DATABASE_URL` 环境变量的填充来源（不覆盖已存在的 shell/注入值，优先级契约不变：config 显式值 > `.env`/环境变量 > 报错）

## Impact

- `packages/server`：`src/cli.ts`、`src/plugin/vitePlugin.mts` 各加一处 dotenv 加载；版本 0.0.28 → 0.0.29
- 发布后所有 app 项目：`pnpm dev` / `pnpm db:push` 只配 `.env` 即可工作（模板 `.env.example` 本地段从「形同虚设」变为真实可用）
- 存量项目零破坏：无 `.env` 时行为不变（fallback 或显式配置）；发布注入不受影响（dotenv 不覆盖已存在值）
- 用户侧动作：发版后 app-docly 等项目可去掉 config 里的 databaseUrl，只留 `.env`（可选，显式 config 继续有效）
