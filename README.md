# lightfish-platform

把多个前端应用收拢到一个域名下的网关，外加一套发布流程。每个应用有自己的访问域名（或路径）和运行时配置，发布、回滚、切换配置都通过管理接口完成，不用重新部署网关。

项目采用 workspace monorepo，一步一步来。**目前只包含第一部分：前端网关。**

```
浏览器 / 命令行工具
        │ HTTPS（可选，由 Nginx 终结）
        ▼
┌─────────────────────────────────────────┐          ┌──────────────────────────┐
│  frontend-gateway（NestJS）              │   读写    │  PostgreSQL              │
│                                         │ ◄──────► │  apps                    │
│  页面入口   GET / HEAD                   │          │  app_versions            │
│    按域名 + 路径找到 app                 │          └──────────────────────────┘
│    取该版本的 index.html ────────────────┼────────► 静态站点 / OSS（公共地址）
│    注入 window.__ROUTER_APP_CONFIG__     │
│                                         │
│  管理接口   /routers/*（需要令牌）        │
│  健康检查   /health                      │
└─────────────────────────────────────────┘
```

## 目录结构

```
.
├── apps/
│   ├── frontend-gateway/        前端网关
│   │   ├── src/
│   │   │   ├── common/          统一的响应包络和错误处理
│   │   │   ├── config/          环境变量及其校验
│   │   │   ├── modules/
│   │   │   │   ├── gateway/     页面入口
│   │   │   │   ├── health/      健康检查
│   │   │   │   └── routers/     应用接入配置（DTO、管理接口）
│   │   │   ├── app.module.ts
│   │   │   └── main.ts
│   │   ├── test/                端到端测试
│   │   └── vitest.config*.mts
│   └── backend-gateway/         后端网关
│       ├── src/
│       │   ├── assets/          产物获取：OSS / 本地目录 + 缓存
│       │   ├── config/          环境变量及其校验
│       │   ├── dispatch/        /api/* 执行流程
│       │   ├── health/          健康检查
│       │   ├── registry/        只读 apps 表，解析 latest、拦截停用
│       │   ├── sandbox/         node:vm 沙箱执行器
│       │   ├── trace/           请求 trace 与日志
│       │   ├── app.ts           组装
│       │   └── main.ts
│       └── test/                端到端测试 + fixture 产物
├── packages/
│   └── registry/                应用接入配置的表结构，两个网关共用
│       └── src/
│           ├── entities/        apps、app_versions 两个实体
│           ├── migrations/      数据库迁移
│           ├── typeorm.options.ts  TypeORM 连接配置
│           ├── data-source.ts   给 TypeORM 命令行用
│           └── index.ts
├── deploy/
│   ├── Dockerfile               两个网关共用，构建参数 APP 选择打包哪个
│   ├── docker-compose.yml       两个网关 + PostgreSQL
│   └── nginx.conf.example       放到 Nginx 后面的参考配置
├── .dockerignore
├── .env.example
└── package.json
```

## 常用命令

都在仓库根目录执行。

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 先构建共享包，再本地启动前端网关，改动后自动重启 |
| `pnpm dev:backend` | 本地启动后端网关（固定 3001 端口） |
| `pnpm build`、`pnpm start` | 构建、运行构建产物（前端网关） |
| `pnpm build:backend`、`pnpm start:backend` | 构建、运行后端网关 |
| `pnpm up:postgres` | 只启动 PostgreSQL |
| `pnpm up:all` | 构建镜像并启动两个网关 + PostgreSQL |
| `pnpm down` | 停止并删除容器，数据卷保留 |
| `pnpm typecheck` | 类型检查（先构建共享包） |
| `pnpm test`、`pnpm test:unit`、`pnpm test:e2e` | 前端网关的测试（先构建共享包） |
| `pnpm test:backend` | 后端网关的测试（单元 + 端到端） |
| `pnpm db:generate` | 生成数据库迁移（在共享包里执行） |

`dev`、`build`、`test`、`typecheck` 都会先构建 `packages/registry`（frontend-gateway 引用的是它的构建产物）。要持续改共享包的话，另开一个终端跑 `pnpm --filter @lightfish/platform-registry build:watch`，根目录的命令就不再重复构建。

## 本地开发

需要 Node ≥ 22.12、pnpm 10（没有 corepack 的话先 `npm i -g corepack`，pnpm 的版本由 `package.json` 的 `packageManager` 字段指定）和 Docker。

```bash
cp .env.example .env
# 生成管理令牌，填到 .env 的 ADMIN_TOKEN
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"

pnpm install
pnpm up:postgres     # 只启动 PostgreSQL
pnpm dev             # 启动网关，第一次启动自动建表
```

启动后访问 `http://localhost:3000/health`。代码改动会自动重启。

## 部署

服务器上需要 Docker 和 Docker Compose，不需要 Node。

```bash
cp .env.example .env     # 至少填 ADMIN_TOKEN，并改掉默认的数据库密码
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build

curl http://localhost:3000/health
```

- 网关镜像基于 `node:24-alpine`，以非 root 用户运行，只带生产依赖和构建产物。
- 数据库数据在 `postgres-data` 卷里。备份：`docker exec lightfish-platform-postgres pg_dump -U lightfish lightfish_platform > backup.sql`。
- PostgreSQL 只绑定在宿主机的 `127.0.0.1`，不要把它暴露到公网。
- 升级：拉取代码后重新执行上面的 `up -d --build`，启动时会自动执行还没跑过的数据库迁移。
- 域名和 HTTPS 见 [deploy/nginx.conf.example](deploy/nginx.conf.example)。

国内网络拉不到基础镜像或依赖包时，在 `.env` 里设置 `BASE_IMAGE` 和 `NPM_REGISTRY`（见 `.env.example` 末尾）。

## 环境变量

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `PORT` | | `3000` | 监听端口。容器内固定 3000，compose 用它决定宿主机端口 |
| `DATABASE_URL` | 是 | | 应用接入配置所在的 PostgreSQL 连接串。本地用 compose 起的 Postgres 时，端口和密码要和下面的 `POSTGRES_*` 对得上 |
| `ADMIN_TOKEN` | 是 | | 管理接口令牌，请求头 `Authorization: Bearer <token>` |
| `HTML_CACHE_MAX` | | `200` | index.html 的缓存条数上限，`0` 表示不缓存 |
| `FETCH_TIMEOUT_MS` | | `10000` | 拉取 index.html 的超时（毫秒） |
| `SERVER_API` | | `https://api.lightfish.top` | 页面注入的 SERVER_API 兜底值：app 的 config 没配 SERVER_API 时使用（新发布的 app 常没有 config），app.config 显式配置可覆盖 |
| `LOG_LEVEL` | | `log` | 日志级别：`error` / `warn` / `log` / `verbose` / `debug` |
| `POSTGRES_USER` | compose 用 | | 数据库用户名 |
| `POSTGRES_PASSWORD` | compose 用 | | 数据库密码，会拼进连接串，请只用字母和数字 |
| `POSTGRES_DB` | compose 用 | | 数据库名 |
| `POSTGRES_PORT` | | `5432` | 数据库映射到宿主机的端口 |

必填项缺失或值不合法时，启动会失败并把所有问题一次列出来。

## 接入一个前端应用

```bash
TOKEN=<ADMIN_TOKEN>
curl -X POST http://localhost:3000/routers/app/deploy \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "demo",
    "version": 20261211000001,
    "ossIndexUrl": "https://你的静态站点/demo/20261211000001/index.html",
    "path": "/demo",
    "config": { "API_URL": "https://api.example.com" }
  }'
```

然后访问 `http://localhost:3000/demo/`，返回的就是这个版本的 index.html，`</head>` 前多了一段脚本：

```html
<script>window.__ROUTER_APP_CONFIG__={"API_URL":"https://api.example.com","version":20261211000001,"appName":"demo"};</script>
```

应用代码里直接读 `window.__ROUTER_APP_CONFIG__`。本地调试用 `path` 就够了；有域名时改成 `domain`。

### 页面入口

- 只处理 `GET` 和 `HEAD`。`/health*` 和 `/routers*` 是网关自己的接口，不会被接管。
- **匹配规则**：在启用的 app 里，域名一致（忽略大小写和端口）且路径以绑定的路径开头的才算命中。多条命中时，路径更长的优先；路径一样长时绑了域名的优先；再相同则创建早的优先。域名和路径都没绑定的 app 不参与匹配。
- 命中后返回 `200`，并带上这个 app 配置的自定义响应头。没有命中返回 `404` 页面，取不到 index.html 返回 `502` 页面。
- index.html 按地址缓存在内存里（`HTML_CACHE_MAX`）。发布和回滚会换地址，所以立刻生效；改 `config` 也是立刻生效，因为注入发生在每次请求时。

## 管理接口

所有接口都在 `/routers/` 下，都要带 `Authorization: Bearer <ADMIN_TOKEN>`。

| 接口 | 方法 | 请求体 | 说明 |
| --- | --- | --- | --- |
| `/routers/document/read` | GET | | 读取全部 app 的配置和发布历史 |
| `/routers/document/replace` | POST | `{ version, apps: [...] }` | 用一份完整的文档覆盖全部 app |
| `/routers/app/get` | POST | `{ id }` | 查询单个 app |
| `/routers/app/deploy` | POST | `{ id, version, ossIndexUrl, note?, domain?, path?, enable?, config? }` | 发布：没有这个 id 就新建，有则追加一个版本 |
| `/routers/app/update` | POST | `{ id, domain?, path?, enable?, config?, headers? }` | 局部更新，没传的字段不动；`domain`、`path` 传空串表示解绑 |
| `/routers/app/remove` | POST | `{ id }` | 删除 app，连同发布历史 |
| `/routers/app/rollback` | POST | `{ id, version }` | 回滚到发布历史里的某个版本，不追加记录 |

响应统一是 `{ success, data, code }`：

```json
{ "success": true, "data": { ... }, "code": 200 }
{ "success": false, "code": 400, "message": "版本号已存在，禁止重复发布: 1" }
```

出错时 HTTP 状态码仍然是 200（`POST` 成功时是 201），是否成功以 `success` 为准，真正的状态码在 `code` 里。

`document/replace` 的请求体就是 `document/read` 返回的 `data`，可以用它做导入导出：

```json
{
  "version": "1",
  "apps": [
    {
      "id": "demo",
      "domain": "demo.example.com",
      "enable": true,
      "config": { "API_URL": "https://api.example.com" },
      "headers": { "x-app": "demo" },
      "currentVersion": 20261211000001,
      "ossIndexUrl": "https://.../20261211000001/index.html",
      "publishList": [
        {
          "version": 20261211000001,
          "ossIndexUrl": "https://.../20261211000001/index.html",
          "publishedAt": "2026-12-11T00:00:00.000Z",
          "note": "first"
        }
      ]
    }
  ]
}
```

`deploy` 里的 `domain`、`path`、`enable`、`config` 只在新建 app 时生效，之后要改用 `update`。同一个 app 的 `version` 不能重复。

## 后端网关

`apps/backend-gateway`（:3001）：`/api/{appName}/{version}/*` 的统一入口。按「应用名 + 版本」从产物存储热加载该版本的 API 代码，在 `node:vm` 沙箱里执行，统一返回 `{ success, data, code }`。

### 产物约定

每个应用每个版本一份产物，路径约定与前端静态资源同一棵存储树：

```
{存储根}/{appName}/{version}/server/manifest.json   路由清单：pattern -> 文件
{存储根}/{appName}/{version}/server/*.js            路由模块（CommonJS，default 导出 handler）
```

产物由业务仓库的 `lightfish-server build` 生成（路由文件约定见该工具链的 SKILL.md），先传代码、最后传 manifest。

handler 里 `c.get('db')` 拿共享连接池的 Drizzle 实例、`c.get('params')` 拿路由参数、`c.get('appName'/'version')` 拿租户信息；`return` 数据、`throw ServerError`，包络由网关统一处理。

### 版本解析与停用

- URL 里的 `version` 是具体版本号，或 `latest`——后者查 `apps` 表的当前版本（缓存几秒）。
- **应用不存在或已停用时，`latest` 和固定版本的请求都返回 `code: 404`**：页面 404 的同时 API 整体下线。启用的应用，所有历史版本的固定版本请求照常可调（发布/回滚期间新旧版本共存）。
- 网关不校验版本号是否在发布历史里：不存在的版本走「manifest 缺失 → `code: 404`」（带短暂负缓存）。

### 环境变量

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `PORT` | | `3001` | 监听端口，容器内固定 3001 |
| `DATABASE_URL` | 是 | | 与前端网关共用同一个 PostgreSQL |
| `OSS_BASE_URL` | 二选一 | | 产物存储的 HTTP 基址（容器部署用） |
| `LOCAL_DEV_DIR` | 二选一 | | 本地产物目录（本地开发用，与 OSS_BASE_URL 互斥） |
| `HANDLER_TIMEOUT_MS` | | `10000` | handler 单次执行超时，超时返回 `code: 503` |
| `FETCH_TIMEOUT_MS` | | `10000` | 拉取产物的超时 |
| `MANIFEST_CACHE_MAX` | | `500` | manifest 缓存条数上限 |
| `MODULE_CACHE_MAX` | | `1000` | 编译后模块的缓存条数上限 |
| `NEGATIVE_CACHE_TTL_MS` | | `5000` | manifest 缺失的负缓存时长，0 表示不缓存 |
| `LOG_LEVEL` | | `info` | `error` / `warn` / `info` / `debug` |
| `TRACE_DIR` | | （不落盘） | 日志落盘目录：配置即启用（compose 兜底 `/app/logs` 并挂载宿主机 `logs/backend-gateway`） |
| `TRACE_RETENTION_DAYS` | | `30` | 落盘日志保留天数，按文件名日期自动清理 |

沙箱内的代码只看到白名单环境变量（默认仅 `NODE_ENV`），数据库密码等网关配置对业务代码不可见。

### 日志与排查

每个请求产生一条 JSON trace（含 appName、version、路由、来源 IP/UA、query、各阶段耗时、业务日志、失败堆栈），并且**每个 `/api/*` 响应都带 `X-Trace-Id` 响应头**——用户反馈问题时让对方提供这个编号即可精确定位。日志双路输出：stdout（`docker logs`，实时查看，json-file 已封顶 10m×3）+ 落盘文件（部署重建不丢）。

落盘文件在 `logs/backend-gateway/backend.<日期>.log`（JSON Lines，一行一事件，保留 30 天自动清理）。排查一条请求：

```bash
grep 'req-<appName>-xxxx' logs/backend-gateway/backend.2026-12-15.log | jq
```

首行是一条启动记录（构建版本、存储模式、日志级别、落盘目录），历史日志可对应到产生它的构建。业务日志在 trace 的 `logs[]` 里按请求起点的偏移时间排列（单请求上限 200 条，溢出计入 `logsTruncated`）。

### 健康检查（:3001）

| 接口 | 说明 |
| --- | --- |
| `GET /health/live` | 进程活着就返回 ok |
| `GET /health/ready` | 数据库连通且接入配置完成首次加载才返回 ok |
| `GET /health` | 汇总，未就绪时 503 |

### 部署

`deploy/docker-compose.yml` 里有 `backend-gateway` 服务，与前端网关共用镜像（构建参数 `APP` 区分）和数据库。`.env` 里需要配 `OSS_BASE_URL`（或 `LOCAL_DEV_DIR`）。Nginx 转发见 `deploy/nginx.conf.example` 的 `location /api/` 段（已默认启用）。

### 测试

```bash
pnpm test:backend    # 单元测试 + 端到端测试
```

端到端测试用 `backend_gateway_test` 库（没有会自动创建），按共享包的迁移建表，产物走 `apps/backend-gateway/test/fixtures/`，与开发库互不影响。

## 健康检查（前端网关 :3000）

| 接口 | 说明 |
| --- | --- |
| `GET /health` | 汇总，数据库连不上时返回 503 |
| `GET /health/live` | 进程活着就返回 ok |
| `GET /health/ready` | 能连上数据库才返回 ok |

## 测试

```bash
pnpm test:unit      # 单元测试，不依赖数据库
pnpm up:postgres    # 端到端测试要用 PostgreSQL
pnpm test:e2e       # 端到端测试
pnpm test           # 全部
```

端到端测试用的是 `.env` 里 `DATABASE_URL` 同一个 PostgreSQL 实例上的 `frontend_gateway_test` 库，没有会自动创建，和开发用的库互不影响。测试会清空这个库里的表，请不要把 `DATABASE_URL` 指向生产库。

## 数据库迁移

表的结构由 `packages/registry/src/entities/` 下的实体定义，这个包是仓库内共享包，以后的网关都引用同一份。没有用 `synchronize` 在启动时自动改表：它处理字段改名的方式是删掉旧列再加新列，数据会丢，而且没有记录、不能回滚。改动都写在迁移文件里，启动时自动执行还没跑过的迁移，部署的人不用额外操作。

改表结构的流程：

```bash
# 1. 改 packages/registry/src/entities/ 下的实体
# 2. 对比实体和本地库的差异，生成迁移文件（需要本地 PostgreSQL 在跑）
#    新文件落在 packages/registry/src/migrations/ 下
pnpm db:generate src/migrations/迁移名
# 3. 看一眼生成的 SQL，不合适可以直接改这个文件
# 4. 在 packages/registry/src/migrations/index.ts 的 MIGRATIONS 里登记新生成的类
# 5. 重启服务，迁移自动执行（pnpm dev 开着的话，登记后保存就会自动重启）
```

两点说明：

- 生成的语句只保证「表和实体一致」，不保证数据安全。比如把字段 `note` 改名成 `remark`，它会生成「删掉 `note`、新增 `remark`」，旧数据就没了。这时要手动改成 `ALTER TABLE ... RENAME COLUMN`。
- 实体没有变化时，命令会提示 `No changes in database schema were found`，不会生成文件（此时命令以非零退出码结束，是预期的）。

提交时把实体、迁移文件和 `index.ts` 一起提交。改了共享包，frontend-gateway 那边要重新构建才能生效（根目录的命令会自动先构建它）。

## 和旧版 frontend-gateway 的差异

接口路径、出入参、响应包络、`window.__ROUTER_APP_CONFIG__` 的注入方式都和旧版一致，调用方不用改。有意改掉的地方：

- **应用接入配置存在 PostgreSQL 里**，不再读写 `routers.json`。
- **管理接口默认要令牌**（`ADMIN_TOKEN`），旧版没有鉴权。
- **网关不持有对象存储的密钥**，不导出 `routers.json`，也不通知后端网关。取 index.html 走公共地址。

## 规划

- [x] 前端网关
- [x] 后端网关
- [ ] 命令行工具
