# Proposal

## Why

后端网关下一步要读 `apps` 表来解析 `latest`，规划里的命令行工具也会用到同一张表。现在这张表的结构（实体和迁移）只存在于 frontend-gateway 里，别的应用要用，只能自己再描述一遍：每多一个使用方就多一份定义，两边是否一致只能靠人盯。趁现在只有一个迁移、测试齐全，把表结构抽成仓库内的共享包，后面的使用方都引用同一份。

## What Changes

- 新增 workspace 包 `packages/registry`（`@lightfish/platform-registry`），存放应用接入配置的表结构：`apps`、`app_versions` 两个实体、全部迁移、TypeORM 连接选项，以及给命令行用的 data-source。
- frontend-gateway 改为从共享包引入实体和连接选项，删掉自己目录下的对应文件。发布、回滚、整份覆盖、页面入口的接口和行为都不变。
- 迁移仍然只由 frontend-gateway 在启动时执行。共享包不连数据库，也不执行迁移。
- 生成迁移的命令 `db:generate` 挪到共享包，新生成的迁移文件落在共享包的 `src/migrations/`。
- 构建、测试、类型检查的脚本先构建共享包，再跑 frontend-gateway；`deploy/Dockerfile` 把共享包带进镜像。
- README 更新目录结构、常用命令和改表结构的流程。

没有 **BREAKING** 变更：`/routers/*` 和 `/health*` 的路径、出入参、响应格式都不变，已有的数据库不需要做任何处理。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

无。

这次是纯重构加构建接线的调整，系统对外的行为没有变化，所以不写 spec（已在 `.openspec.yaml` 设 `skip_specs: true`）。后端网关读取注册表的行为，放到它自己的 change 里写。

## Impact

- **代码**：frontend-gateway 搬走 7 个文件（两个实体、`bigint-to-number`、迁移文件、`migrations/index.ts`、`typeorm.options.ts`、`data-source.ts`），4 个文件改引用路径（`app.module.ts`、`routers.module.ts`、`routers.service.ts`、`routers.service.spec.ts`）。控制器、DTO、守卫、页面入口、健康检查不动。
- **依赖**：frontend-gateway 新增对 `@lightfish/platform-registry` 的 workspace 依赖；共享包依赖 `typeorm`、`reflect-metadata`，版本范围和 frontend-gateway 保持一致；`pnpm-lock.yaml` 随之更新。
- **构建**：`pnpm-workspace.yaml` 增加 `packages/*`；根目录和 frontend-gateway 的 `build`、`dev`、`test`、`test:unit`、`test:e2e`、`typecheck`、`db:generate` 脚本；`deploy/Dockerfile` 的依赖安装、构建、运行三个阶段。
- **数据库**：表结构和迁移历史都不变。
- **文档**：README 的目录结构、常用命令、数据库迁移三节。
- **不涉及**：环境变量、`docker-compose.yml`、`nginx.conf.example`、`openspec/config.yaml`。
