# Design

## Context

动机见 proposal.md。和做法有关的现状：

- 应用接入配置的表结构分散在 frontend-gateway 的三处：`src/modules/routers/entities/`（两个实体和一个列转换器）、`src/migrations/`（迁移文件和登记表 `MIGRATIONS`）、`src/database/typeorm.options.ts`（连接选项，启动时自动跑迁移）。`src/data-source.ts` 只给 `migration:generate` 用。引用它们的是 `app.module.ts`、`routers.module.ts`、`routers.service.ts`、`routers.service.spec.ts`。
- frontend-gateway 用 `nest build`（即 `tsc`）编译，`rootDir` 是 `src`，运行时执行 `node dist/main.js`。
- 测试有两层：单元测试用假的仓库手写构造 `RoutersService`；e2e 通过 `AppModule` 起整个应用，连真实的 PostgreSQL。
- 镜像分三个阶段：装全部依赖、构建、装生产依赖后拼出运行镜像。依赖安装用 `--frozen-lockfile`。
- TypeORM 1.1.4 的 `migration:generate` 把「名字」参数当成相对当前工作目录的路径，新文件写在它的同级目录下。

## Goals / Non-Goals

**Goals:**

- `apps`、`app_versions` 的表结构在仓库里只有一份定义，后面的使用方（后端网关、命令行工具）直接引用。
- frontend-gateway 对外的行为完全不变，已有的数据库不需要任何处理。
- 改表结构仍然是一条命令，流程和现在一样多不了步骤。
- 镜像自包含，部署命令不变。

**Non-Goals:**

- 后端网关怎么读这张表。那是它自己的 change。
- 把发布逻辑（`RoutersService`、DTO、视图类型 `routers.types.ts`）搬进共享包。两个网关对这张表做的事不同，只共享表结构。
- 把 TypeORM 换成 Drizzle。
- 给 frontend-gateway 已有的行为补 spec。

## Decisions

### 1. 共享包只放表结构，不连数据库

包的位置和内容：

```
packages/registry/
  package.json            @lightfish/platform-registry，private
  tsconfig.json
  tsconfig.build.json
  src/
    index.ts              导出 AppEntity、AppVersionEntity、MIGRATIONS、typeormOptions
    entities/             app.entity.ts、app-version.entity.ts、bigint-to-number.ts
    migrations/           1796977214047-Init.ts、index.ts
    typeorm.options.ts
    data-source.ts        只给 migration:generate 用，不从 index 导出
```

`typeormOptions(databaseUrl)` 的签名不变，仍是一个纯函数，返回带 `migrationsRun: true` 的选项。迁移只在 frontend-gateway 启动时执行，这一点和现在一样。

备选：让包自己管理连接，或把 `RoutersService` 搬进来（否决）。写逻辑属于发布控制面，后端网关只读，两者没有可共享的行为。

### 2. 应用引用构建后的产物，不直接引用 TS 源码

包用 `tsc` 编译成 CommonJS 并输出类型声明，frontend-gateway 通过 `node_modules` 里的 workspace 软链引用 `dist`。

frontend-gateway 的 `rootDir` 是 `src`，直接引用包里的 TS 源码会落在 `rootDir` 之外；运行时执行的也是 JS，本来就需要构建产物。

代价是：用到 frontend-gateway 的命令要先构建共享包（见决策 4）。

备选：把包的入口直接指向 `src/index.ts`（否决，和 `rootDir` 冲突）；TypeScript 项目引用（否决，`nest build` 不会构建被引用的项目）。

### 3. `typeorm` 是包的普通依赖，版本范围和 frontend-gateway 一致

两个包都写 `^1.1.4`，`reflect-metadata` 同理写 `^0.2.2`。

TypeORM 把实体的元数据登记在它自己这个模块实例里。进程里如果有两份 `typeorm`，实体装饰的是一份，`DataSource` 从另一份读，启动时会报找不到实体，所以整个仓库只能解析出一份。版本范围一致时，锁文件只会解析出一个版本，`node_modules/@lightfish/platform-registry` 就是指向 `packages/registry` 的普通软链。

不声明成 peerDependency 的原因：pnpm 对带 peerDependency 的工作区包有一套「注入」处理，默认设置下可能把它做成安装时的副本，而镜像里的 `dist` 是在 `pnpm install` 之后才构建的，副本里看不到它。这是我对 pnpm 行为的判断，没有实测，所以设计上直接绕开，不依赖这部分行为。

备选：peerDependency 加 `dedupe-injected-deps`、`inject-workspace-packages` 等设置调参（否决，依赖安装时的细节，出错时不好定位）。

### 4. 构建顺序写在根目录脚本里，显式分两步

README 约定所有命令都在仓库根目录执行，所以先构建共享包这一步统一加在根目录的脚本上，frontend-gateway 自己的脚本除了删掉 `db:generate` 都不动。开发中要持续改共享包时，另开一个终端跑包的 `build:watch`。

| 根目录脚本 | 改法 |
| --- | --- |
| `build` | 先 `pnpm --filter @lightfish/platform-registry build`，再构建 frontend-gateway |
| `dev`、`test`、`test:unit`、`test:e2e`、`typecheck` | 开头先构建共享包 |
| `db:generate` | 改为 `pnpm --filter @lightfish/platform-registry db:generate` |

不用 `pnpm --filter frontend-gateway...` 这种写法，是因为它不保证按依赖顺序执行，显式两步没有歧义。

### 5. 生成迁移在共享包里做

包的脚本：`tsc -p tsconfig.build.json`，然后 `node --env-file-if-exists=../../.env node_modules/typeorm/cli.js migration:generate -d dist/data-source.js`。

用法不变，仍然是 `pnpm db:generate src/migrations/<名字>`。`pnpm --filter` 会把工作目录切到包里，命令行按当前目录解析路径，所以新文件落在 `packages/registry/src/migrations/`。生成后照旧在 `MIGRATIONS` 里登记，只是登记表换成了包里的那一份。`../../.env` 和 `apps/*` 一样指向仓库根目录。

### 6. 迁移历史不受影响

`typeorm_migrations` 表里记的是迁移类的名字（`Init1796977214047`），不是文件路径。类名不变，已建过表的库启动时不会重跑迁移。

### 7. Dockerfile 带上共享包

- 装依赖的两个阶段：多拷一份 `packages/registry/package.json`，否则 `--frozen-lockfile` 会因为锁文件和清单对不上而失败。
- 构建阶段：把包的 `node_modules` 从依赖阶段拷过来，构建命令改成决策 4 里的两步。
- 运行阶段：多拷包的 `node_modules` 和 `dist`。

`.dockerignore` 已经排除了 `**/dist`，包在镜像里构建，不需要改。

## Risks / Trade-offs

- [装出两份 `typeorm`，启动报找不到实体] → 版本范围保持一致；e2e 会启动 `AppModule`，这个问题一出现测试就红。
- [改了共享包忘记重新构建，frontend-gateway 跑的是旧代码] → 根目录的 `dev`、`test`、`typecheck`、`build` 都先构建共享包；README 写明持续改包时开 `build:watch`。
- [镜像漏带共享包的 `node_modules` 或 `dist`，容器起不来] → 验收包含 compose 构建镜像并访问 `/health`。
- [锁文件里没有新包，镜像构建失败] → 同一个 change 里执行 `pnpm install` 并提交 `pnpm-lock.yaml`。
- [`@PrimaryGeneratedColumn()` 靠装饰器元数据推断列类型，跨包后可能丢失] → 元数据在包编译时写进产物，包的 tsconfig 继承已开启 `emitDecoratorMetadata` 的 `tsconfig.base.json`；e2e 覆盖。
- 权衡：根目录每条相关命令多一次很小的 `tsc` 构建；进程的依赖解析多一层 workspace 软链。

## Migration Plan

1. 本地实现后依次验证：`pnpm typecheck`、`pnpm test`、`pnpm up:all` 构建镜像并确认 `/health` 就绪。
2. 部署命令不变。没有新的迁移，已有数据不动。
3. 回滚：回退提交后重新构建镜像即可，数据库没有任何变化。
4. 其他开发机拉取后先执行一次 `pnpm install`。
