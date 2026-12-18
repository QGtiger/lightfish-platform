# Design

## Context

0.0.28 的严格解析契约（config > env > throw）落地时，`process.env.DATABASE_URL` 只有两个来源：shell 导出、发布客户端注入。**项目 `.env` 文件不在其中**——CLI 不加载 dotenv（依赖挂名未用）、Vite 插件不加载、Vite 本体也不把 `.env` 塞进 `process.env`（只暴露 `VITE_*` 给 `import.meta.env`）。后果：错误提示引导用户「配置 .env」，但按提示配置必然失败；模板 `.env.example` 本地段形同虚设；app-docly 实锤（只配 `.env` → `pnpm dev` 起不来）。

## Goals / Non-Goals

**Goals:**

- CLI 与 Vite 插件两条入口在解析连接串**之前**自动加载项目 `.env`（cwd）
- 非覆盖语义：只填充缺失键，shell/注入环境变量永远优先（发布注入安全）
- 零配置依赖：用户项目不需要装 dotenv、不需要 shell 导出

**Non-Goals:**

- 不做 `.env.local` / 多环境链（保持与 `.env.example` 单文件形态一致）
- 不改变解析优先级契约（config > .env/env > throw，本 change 只补「.env 进 process.env」这一段）
- 不动 `publish` 侧已有的 `loadDotenv`（它有自己的 base+local 语义）

## Decisions

### 1. 激活挂名的 `dotenv ^9.0.2` 依赖，不引新包

依赖已存在（挂名），删除「挂名」状态即完成大半。

### 2. 两个入口各自加载，时机都早于任何配置解析

- `src/cli.ts`：模块顶层 `dotenv.config()`——commander 的 action 执行前已生效，覆盖所有子命令
- `src/plugin/vitePlugin.mts`：**模块顶层** `dotenv.config()`——Vite 插件模块的 import 早于 `configureServer`（即早于 `loadConfig` 对用户 config 的动态 import）。放模块顶层而非 loadConfig 内部，原因：用户 config 文件顶层调用 `defineConfig` 时就急切解析（0.0.27 的急切抛错路径），dotenv 必须早于那个 import
- 两处重复加载无害：dotenv 默认不覆盖已存在的键，后加载方是空操作

### 3. 用同步 `dotenv.config()`，不用 `dotenv.config({ override })`

- `override: false`（默认）：已存在的 shell/注入值不被 `.env` 覆盖——发布注入线上库的场景绝对安全
- 项目 `.env` 的开发库值只在「shell/注入都没给」时生效——正好是「本地开发」语义

### 4. 收敛 `resolveDatabaseUrl` 的错误文案

提示保持「config 字段或 .env 的 DATABASE_URL」——本次修复后这条提示首次完全属实，无需改动。

## Risks / Trade-offs

- [模块顶层 dotenv.config 在无 .env 时静默空操作] → 预期行为；缺连接串时由 resolveDatabaseUrl 的既有报错兜底
- [dotenv ^9 的 `override` 默认值依赖] → 单测锁定「不覆盖已有 process.env」语义
- [vitePlugin 模块顶层副作用影响测试隔离] → 测试中已 mock 模块级依赖的先例；必要时把 dotenv 调用抽为可注入 helper

## Migration Plan

实现 → 单测 → `pnpm --filter @lightfish/server build` → 版本 0.0.29 → 用户 OTP 发布 → app-docly 复验（去 config.databaseUrl、纯 `.env` → `pnpm dev` + `db push` 全通）→ 模板 `.env.example` 本地段恢复 `DATABASE_URL` 说明 → 推 ecs 收尾。

回滚：还原两处入口的 dotenv 调用即回 0.0.28 行为；无数据迁移。

## Open Questions

（无——场景即 app-docly 的实测路径，语义与发布注入的交互已在设计里推演。）
