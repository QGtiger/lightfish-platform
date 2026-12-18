# Tasks

## 1. .env 自动加载

- [x] 1.1 `src/cli.ts` 模块顶层加载项目 `.env`（`dotenv.config()`，非覆盖式；命令执行前生效，覆盖所有子命令）。验证：临时项目只配 `.env`（无 config.databaseUrl）时 `lightfish-server db push` 能解析到连接串并执行（不再报「数据库连接未配置」）
- [x] 1.2 `src/plugin/vitePlugin.mts` 模块顶层同样加载（覆盖用户直接运行 `vite` 的场景）。验证：app-docly 场景回归——config 无 databaseUrl、仅 `.env` 时 `pnpm dev` 启动且本地接口连库成功
- [x] 1.3 单测：锁定「不覆盖已有 process.env」语义（dotenv 加载后 shell 已设置的值不被 `.env` 覆盖）。验证：`pnpm --filter @lightfish/server test` 绿
- [x] 1.4 版本 0.0.28 → 0.0.29。验证：`pnpm --filter @lightfish/server build` 成功

## 2. 模板与验收

- [x] 2.1 模板 `.env.example` 本地段恢复 `DATABASE_URL`（开发库）说明——0.0.29 起真实生效；`lightfish-server.config.js` 的 env-first fallback 与注释保持（零 `.env` 用户仍可用）。验证：新脚手架项目按 `.env.example` 只填本地段即可 `pnpm dev`。附注：模板 scripts 同步增加 `db:push` / `db:migrate`（0.0.29 起读 `.env` 生效）
- [x] 2.2 端到端复验（app-docly + 全新脚手架）：纯 `.env`（仅填开发库）→ `pnpm dev` 启动 + 本地接口连库成功 ✓；`pnpm release` 迁移目标仍为注入的线上库 ✓（cli-e2e-check v20261216101348 实发验证）。附注：全新脚手架复验发现既有副本需带 server/migrations 资产（迁移状态依赖项目文件，已沉淀规则）；工具链按 schema 落后的副本静默 DROP 线上列的破坏性同步为独立隐患（后续候选）

## 3. 发布与收尾

- [x] 3.1 发布 `@lightfish/server@0.0.29`（用户终端 OTP）。验证：`npm view @lightfish/server version` 返回 0.0.29；发布产物凭据清扫
- [x] 3.2 app-docly 依赖升 0.0.29 后全场景复验（dev / db push / release 三态）。验证：全过
- [x] 3.3 平台仓提交 + 推 ecs（含 app-docly 侧修复的同步说明）。验证：push 成功

## Workflow follow-up

- 归档本 change（MODIFIED 同步进主 spec `server-toolchain`）。
- 后续候选（不在本 change）：工具链 `db push` 非交互破坏性同步保护（passwordHash 事故教训）。
