# @lightfish/cli

Lightfish 平台的脚手架与发布 CLI：`create-lightfish` 一键创建 React Vite 全栈项目，`lightfish publish` 在终端/CI 完成「构建 → OSS 上传 → 带鉴权登记发布」。

与 golive 桌面端共用平台 `/routers/*` 发布契约（`Authorization: Bearer <ADMIN_TOKEN>`）。

## 创建项目

```bash
pnpm create lightfish my-app
# 或
lightfish create my-app --template react-vite
```

模板内置 react-vite 全栈形态（Vite 前端 + `@lightfish/server` 后端，工具链 `^0.0.28`）。项目内 `lightfish-server.config.js` 只含 `apiDir` 与 `appName`——**不要写 `databaseUrl`**（它的优先级高于环境变量，会覆盖发布客户端注入的线上库指向）。

## 发布（lightfish publish）

```bash
lightfish publish --app my-app            # 构建 + 上传 + 登记
lightfish publish --dry-run               # 只打印将做什么
lightfish publish --no-notify --no-build  # 只上传已有 dist
```

### 环境变量契约

在项目 `.env` / `.env.local` 或 shell 环境中配置（缺失项会在发布前一次性列出）：

| 变量 | 必需场景 | 说明 |
| --- | --- | --- |
| `OSS_REGION` / `OSS_BUCKET` / `OSS_ACCESS_KEYID` | 总是 | 对象存储与凭据 |
| `OSS_ACCESS_KEYSECRET` | 总是 | Secret 的正确拼法；旧拼法 `OSS_ACCESS_KEYSECRECT` 继续兼容（二选一） |
| `ADMIN_TOKEN` | 登记发布时 | 平台管理令牌，与 golive / 网页管理后台同一个（服务端 `.env` 的 `ADMIN_TOKEN`） |
| `DEPLOY_API_URL` | 登记发布时 | **前端网关**的管理接口完整地址，如 `http://<主机>:3000/routers/app/deploy`——`api.*` 域名是后端数据网关，上没有 `/routers/*` |
| `DEPLOY_DATABASE_URL` | 项目含 server 时 | **发布迁移的目标库（线上库）**。本地开发的 `DATABASE_URL`（开发库）与发布无关 |
| `DATABASE_URL` | 仅本地开发 | 开发库连接串：`lightfish-server dev` / 手动 `db push` 用，不参与发布 |

### 登记语义

- 登记即平台 `POST /routers/app/deploy`：应用不存在则创建，存在则追加版本；重复版本号会被平台拒绝。
- HTTP 状态恒为 200，真正的结果在响应信封 `{ success, data, code }` 里，`success !== true` 视为失败。

## 开发

```bash
pnpm build   # tsup 构建双入口 + 拷贝模板到 dist/templates
pnpm test    # vitest
pnpm dev -- my-app --yes --skip-install
```
