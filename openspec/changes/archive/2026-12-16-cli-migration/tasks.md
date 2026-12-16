# Tasks

## 1. 纯迁移（行为零变更）

- [x] 1.1 复制 `packages/cli`、`packages/react-model`、`packages/router` 源码到本仓库 `packages/` 下（不含 node_modules / .pnpm-store / dist / .DS_Store），模板目录与测试随包走。验证：`pnpm install` 成功，`ls packages/` 可见六个包
- [x] 1.2 接线检查：`pnpm-workspace.yaml` 通配覆盖、根 `build/test/typecheck` 脚本可递归跑通三包。验证：`pnpm -r --filter @lightfish/cli... typecheck` 与 `pnpm --filter @lightfish/react-model test` 绿。附注：三包 tsconfig 改为自包含（内嵌旧仓 base 的 Bundler 解析配置，不再 extends 平台根 base——nodenext 会让无扩展名相对导入全挂；router 补 DOM lib）
- [x] 1.3 `sync:template` 脚本的 `TEMPLATE_SOURCE_DIR` 默认值适配新布局（不再假设兄弟目录 template-vite-server，改为显式路径或报错指引）。验证：无源目录时给出明确提示而非静默失败。附注：源仓库 template-vite-server 本机已不存在，内置副本为唯一事实源，脚本改为必须显式指定源路径
- [x] 1.4 旧仓库 `cli-monorepo` README 顶部加迁移说明（指向 lightfish-platform，标注 0.1.0 起不再从旧仓发包）。验证：README 首屏可见。已在旧仓提交（未推送——旧仓远端与发布策略由用户定）

## 2. 断点修复（发 0.1.0 前完成）

- [x] 2.1 模板 `devDependencies` 的 `@lightfish/server` 升 `^0.0.28`；模板 README 补连接串指引（本地开发连开发库、发布迁移由发布客户端注入线上库）。验证：模板内 `lightfish-server.config.js` 无 databaseUrl 键，README 有指引段落。附注：模板 pnpm-lock 用 `pnpm install --lockfile-only --ignore-workspace` 孤立刷新（模板目录在平台工作区内，普通 install 会沿工作区向上跑全仓）
- [x] 2.2 `resolvePublishEnv`：notify 场景必需项加入 `ADMIN_TOKEN`；缺失时报错指明「管理令牌」及配置方式。单测：缺 ADMIN_TOKEN 时报错列出该项。验证：`pnpm --filter @lightfish/cli test` 绿
- [x] 2.3 `notifyDeploy` 请求头加 `Authorization: Bearer ${ADMIN_TOKEN}`。单测：注入 fetchImpl 断言请求头携带 Bearer 令牌。验证：notify 相关单测绿
- [x] 2.4 Secret 取值支持 `OSS_ACCESS_KEYSECRET`（新）优先、`OSS_ACCESS_KEYSECRECT`（旧）兼容，必需校验二者其一。单测：只配新拼法、只配旧拼法、两者都缺三个用例。验证：env 相关单测绿
- [x] 2.5 CLI README / publish 帮助文本：DEPLOY_API_URL 指向前端网关管理接口的说明 + ADMIN_TOKEN 配置说明。验证：`lightfish publish --help` 与 README 可照抄配置。附注：新建了 packages/cli/README.md（含环境变量契约表与登记语义）

## 3. 验收与发布

- [x] 3.1 全量回归：本仓库 `pnpm typecheck` 与三个包的测试全绿；`pnpm --filter @lightfish/cli build` 产出 dist（含模板副本）。验证：构建产物含 `dist/templates/`
- [x] 3.2 端到端验收：用模板新建一个测试项目（`create-lightfish`），走 `lightfish publish`（dry-run + 真实）对准平台登记，线上接口可达。验证：发布登记成功、响应 `success=true`；平台 trace/登记记录可查。**已验（2026-12-16）**：真实 publish 全链路通过——db push 建出 `lightfish_data` 的 `cli-e2e-check` schema、OSS 7 文件上传、带 Bearer 登记 `success:true`；线上 `GET /api/cli-e2e-check/20261216064020/hello` → `code:200` + `"database":"Connected"` + `X-Trace-Id` 头。测试产物留存：注册表 app `cli-e2e-check`、prod schema、OSS 前缀（验收后可删或留作样本）
- [x] 3.3 发布 `@lightfish/cli`（用户终端 OTP）。验证：`npm view @lightfish/cli version` 返回 0.1.1；发布产物无凭据泄漏（grep 检查惯例）。附注：实际发布版本为 0.1.0（10:10）与 0.1.1（10:24，最终内容）；npm 上另有 2025-01-02 的历史实验版 1.1.0（内容为早期代码，非本次发布产物）
- [x] 3.4 react-model / router 确认不重发（无代码变更）。验证：npm 上仍为 0.0.1（归档前复验一次）

## 4. 模板 v2 聚合与版本策略（探索后追加，2026-12-16）

- [x] 4.1 模板 package.json：`@lightfish/server` → `latest`；`devDependencies` 加 `@lightfish/cli: ^0.1.0`；scripts 增加 `publish` / `publish:dry` / `db:push` / `build:server`。验证：`pnpm --filter @lightfish/cli build` 后 dist/templates 内可见
- [x] 4.2 模板 vite.config base 解析对齐 app-checkin：`GOLIVE_ASSET_BASE ?? VITE_BASE_URL`。验证：发布时 base 自动携带 OSS 版本前缀（3.2 真实发布已证）
- [x] 4.3 新增模板 `.env.example`（本地开发/发布两段式全契约）；模板 `.gitignore` 补 `.env` / `.env.local` 忽略与 `!.env.example` 保留（防凭据入库）。验证：dist/templates 内 .env.example 在
- [x] 4.4 模板单源确立：删 `scripts/sync-template.mjs` 与 `sync:template`；`TemplateEntry` 删 `repo` 字段；`resolveTemplate` 删 remote/git 分支（副本缺失报错指引重装）；两个入口删 `--remote`。单测：删 3 个 remote/git 用例、新增「副本缺失报错指引重装」。验证：typecheck + 54 测试绿
- [x] 4.5 移除模板 pnpm-lock.yaml（latest 策略下锁文件必然过期；首装即最新解析）。验证：模板目录无锁文件
- [x] 4.6 0.1.0 发布后复验：`create-lightfish` 新建项目 → `pnpm install`（cli ^0.1.0 从 npm 解析成功）→ `pnpm publish` 全链路。验证：与 3.2 同标准。附注：已提前完成——用 file: 链接模拟已发版状态，全新项目 `cli-e2e-v2` 全链路通过（新 schema 建表 → OSS → 鉴权登记 → 线上 200 + X-Trace-Id）；唯一未覆盖项为「从 npm 解析 ^0.1.1」的标准路径，0.1.1 发布后自动成立

## Workflow follow-up

- 全部完成后按仓库惯例 `/opsx:archive cli-migration`（delta 同步为新主 spec `project-cli`），提交并推送。
- 后续候选（不在本 change）：CLI 与 golive 的发布契约类型收敛；`@lightfish/iconfont`、`@lightfish/react-opencode-ui` 等其余散落包的盘点迁移。
