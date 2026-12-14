# Tasks

## 1. 共享包能独立构建

- [x] 1.1 用 `git mv` 把 7 个文件从 frontend-gateway 搬到 `packages/registry/src/`：实体和 `bigint-to-number.ts` 到 `entities/`，迁移到 `migrations/`，`typeorm.options.ts`、`data-source.ts` 到 `src/` 下；修正 `typeorm.options.ts` 里对迁移和实体的相对引用，更新 `data-source.ts` 注释里的命令路径；新增 `src/index.ts` 导出 `AppEntity`、`AppVersionEntity`、`MIGRATIONS`、`typeormOptions`。验证：`git status` 里这 7 个文件显示为 renamed，`apps/frontend-gateway` 下不再有 `src/database/`、`src/migrations/`、`src/modules/routers/entities/`。
- [x] 1.2 新建 `packages/registry/package.json`（`@lightfish/platform-registry`，private；依赖 `typeorm ^1.1.4`、`reflect-metadata ^0.2.2`；开发依赖 `typescript ^6.0.2`、`@types/node ^24.0.0`；脚本 `build`、`build:watch`、`typecheck`、`db:generate`）、`tsconfig.json`、`tsconfig.build.json`（继承 `tsconfig.base.json`，输出 `dist` 和类型声明）；`pnpm-workspace.yaml` 增加 `packages/*`。验证：`pnpm install` 成功，`pnpm -r exec pwd` 的输出包含 `packages/registry`。
- [x] 1.3 构建共享包：`pnpm --filter @lightfish/platform-registry build` 和 `pnpm --filter @lightfish/platform-registry typecheck` 通过。验证：`packages/registry/dist/` 下有 `index.js`、`index.d.ts`、`data-source.js`。
- [x] 1.4 确认 `typeorm` 只有一份。验证：在仓库根目录执行 `ls node_modules/.pnpm | grep '^typeorm@'`，只输出一行；出现多行说明版本范围没对齐，回头检查 1.2 和 frontend-gateway 的 `package.json`。

## 2. frontend-gateway 改用共享包

- [x] 2.1 `apps/frontend-gateway/package.json` 增加 `"@lightfish/platform-registry": "workspace:*"`，删除 `db:generate` 脚本；`typeorm`、`reflect-metadata` 的版本范围保持 `^1.1.4`、`^0.2.2` 不动。验证：`pnpm install` 后 `ls -l apps/frontend-gateway/node_modules/@lightfish/` 里的 `platform-registry` 是指向 `packages/registry` 的软链。
- [x] 2.2 改 4 个文件的引用：`app.module.ts`、`routers.module.ts`、`routers.service.ts`、`routers.service.spec.ts` 从 `@lightfish/platform-registry` 引入。验证：`grep -rnE "entities/|typeorm\.options|data-source|migrations/" apps/frontend-gateway/src apps/frontend-gateway/test` 没有输出。
- [x] 2.3 根目录 `package.json`：`build`、`dev`、`test`、`test:unit`、`test:e2e`、`typecheck` 开头先构建共享包；`db:generate` 改为 `pnpm --filter @lightfish/platform-registry db:generate`。验证：先删掉 `packages/registry/dist`，再在根目录执行 `pnpm typecheck`，命令自动重建共享包并通过。
- [x] 2.4 跑 frontend-gateway 现有的测试（需要本地 PostgreSQL）：`pnpm test`。验证：单元测试和 e2e 全部通过，用例数量和抽离前一样，没有跳过或删减。

## 3. 迁移：历史不变，生成挪到包里

- [x] 3.1 用一个已经初始化过的开发库启动 frontend-gateway（`pnpm dev`）。验证：启动前后 `SELECT * FROM typeorm_migrations` 都只有 `Init1796977214047` 一行，`apps` 表原有数据还在，带令牌访问 `/routers/document/read` 返回的内容和抽离前一致。
- [x] 3.2 实体没有变化时生成迁移：在根目录执行 `pnpm db:generate src/migrations/CheckRegistry`。验证：输出 `No changes in database schema were found`，`packages/registry/src/migrations/` 没有新文件（这条命令此时以非零退出码结束，是预期的）。
- [x] 3.3 实体有变化时生成迁移：临时给 `AppEntity` 加一列，执行 3.2 的命令。验证：新文件出现在 `packages/registry/src/migrations/` 下，文件名以时间戳加 `CheckRegistry` 开头；确认后删掉新文件、还原实体，`git status` 和任务开始时一样。

## 4. 镜像

- [x] 4.1 改 `deploy/Dockerfile`：装依赖的两个阶段多拷 `packages/registry/package.json`；构建阶段拷入包的 `node_modules`，构建命令改成先构建共享包再构建 frontend-gateway；运行阶段拷入包的 `node_modules` 和 `dist`。验证：`pnpm up:all` 构建成功，容器处于运行状态。
- [x] 4.2 镜像里的应用能连库并识别共享包里的实体。验证：`curl http://localhost:<PORT>/health` 返回 200 且 `ready.status` 是 `ok`（两份 `typeorm` 的话这里会启动失败）。

## 5. 文档

- [x] 5.1 README「目录结构」加上 `packages/registry`，去掉 frontend-gateway 下的 `database/`、`migrations/` 和实体那一行。验证：文档里列的每个路径逐个 `ls` 都存在。
- [x] 5.2 README「常用命令」「本地开发」「数据库迁移」按新流程改：`db:generate` 在共享包里执行、新生成的文件和登记表都在共享包、改了共享包要先重新构建（或开 `build:watch`）、拉取代码后先 `pnpm install`。验证：照着文档从零走一遍「改实体、生成迁移、登记、重启」的流程能走通。

## 6. 集成检查

- [x] 6.1 干净状态检查：删掉所有 `dist` 和 `node_modules`，在根目录依次执行 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm test`。验证：三条命令都成功。
- [x] 6.2 接口行为不变：`pnpm up:all` 启动后，带令牌依次调用 `/routers/app/deploy`（发布一个测试 app）、`/routers/app/rollback`、`/routers/app/remove` 和 `/routers/document/read`，并访问该 app 的路径。验证：响应仍是 `{ success, data, code }` 的包络，出错时 `code` 和抽离前一致，页面里有注入的 `window.__ROUTER_APP_CONFIG__`。

## Workflow follow-up

- 全部任务完成并验收后，用 `/opsx:archive` 归档。这个 change 没有增量 spec，归档时不会改动主 spec。
- 下一个 change 是后端网关，它依赖这里抽出的 `@lightfish/platform-registry`。
