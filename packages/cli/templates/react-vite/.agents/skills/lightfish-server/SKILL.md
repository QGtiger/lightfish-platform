---
name: lightfish-server
description: lightfish-server 全栈开发约定。在创建或修改 server/schema（数据库表）、server/router（约定式路由 Handler）、执行 lightfish-server 命令（dev / build / db push / release），或在 src/ 前端中调用后端 API（apiRequest）时使用本约定。
---


# lightfish-server 全栈开发指南

## 项目结构速览

```
项目根/
├── src/                          # 前端应用
├── server/
│   ├── schema/index.ts           # Drizzle 数据库 Schema（pgSchema 命名空间隔离）
│   ├── router/                   # 约定式路由：目录即 URL，仅 index.ts / index.js 是路由
│   └── migrations/               # 数据库迁移（db push 自动生成，勿手动编辑）
├── lightfish-server.config.js    # 工具链配置
└── vite.config.ts                # 前端构建配置
```

`lightfish-server.config.js` 示例：

```js
import { defineConfig } from '@lightfish/server';

export default defineConfig({
  apiDir: './server/router',
  // 数据库 schema 前缀；同时是 API 租户名（URL 形如 /api/{appName}/{version}/...）
  appName: 'myapp',
  // 数据库连接（必须）：config 声明与环境变量 DATABASE_URL 二选一，
  // 都没有时 dev / db 命令会直接报「数据库连接未配置」
  databaseUrl: 'postgres://user:password@localhost:5432/myapp_dev',
});
```

> ⚠️ 工具链**不会自动读取 `.env`**。要使用环境变量，请以 `DATABASE_URL=... lightfish-server dev` 的方式传入，或自己在 config.js 里加载（如 `import 'dotenv/config'`）。最省心的方式是把连接串直接写在 config 的 `databaseUrl`。

---

## 一、Schema 定义

### 位置与命名空间

Schema 入口为 `server/schema/index.ts`。使用 `pgSchema(appName)` 创建数据库命名空间，避免多应用之间的表名冲突：

```ts
import { pgSchema, integer, varchar, boolean, timestamp } from 'drizzle-orm/pg-core';

const appSchema = pgSchema('myapp'); // 与 config 中 appName 一致

export const usersTable = appSchema.table("users", {
  id:             integer().primaryKey().generatedAlwaysAsIdentity(),
  email:          varchar({ length: 255 }).notNull().unique(),
  displayName:    varchar({ length: 255 }).notNull(),
  phone:          varchar({ length: 50 }),
  remark:         varchar({ length: 500 }),
  active:         boolean().notNull().default(true),
  createdAt:      timestamp().notNull().defaultNow(),
  updatedAt:      timestamp().notNull().defaultNow(),
});
```

### 常用列类型

| Drizzle 类型 | 对应 PG 类型 | 示例 |
|---|---|---|
| `integer()` | INTEGER | 自增主键 |
| `varchar({ length: N })` | VARCHAR(N) | 字符串 |
| `boolean()` | BOOLEAN | 布尔值 |
| `timestamp()` | TIMESTAMP | 时间戳 |
| `jsonb()` | JSONB | JSON 对象 |
| `text()` | TEXT | 长文本 |
| `doublePrecision()` | DOUBLE PRECISION | 浮点数 |

### 约束速查

- `.primaryKey()` — 主键
- `.notNull()` — 非空
- `.unique()` — 唯一约束
- `.default(value)` — 默认值
- `.defaultNow()` — 默认当前时间
- `.generatedAlwaysAsIdentity()` — 自增（适用于 integer 主键）

---

## 二、后端路由开发

### 2.1 约定式路由

`server/router/` 下的文件系统目录结构自动映射为 URL 路径。

**规则**：
- 只有 `index.ts` / `index.js` 被识别为路由文件
- 目录名即 URL 路径名（区分大小写）
- `[paramName]` 格式的目录名表示动态参数
- 名为 `schema` / `shared` 的目录会被扫描忽略，可用来放辅助代码

```
server/router/
├── index.ts                    →  /
├── users/
│   ├── index.ts                →  /users
│   └── [id]/
│       └── index.ts            →  /users/:id
└── auth/
    ├── login/
    │   └── index.ts            →  /auth/login
    └── register/
        └── index.ts            →  /auth/register
```

### 2.2 Handler 基本形态

框架注入 PG 数据库实例到 `c.get('db')`：

```ts
import type { ContextWithDb } from '@lightfish/server';
import { ServerError } from '@lightfish/server/shared';

// 方法约束（可选）
export const method = 'POST';

type SomeBody = {
  // 请求体类型
};

export default async function handler(c: ContextWithDb) {
  // 1. 获取数据库
  const db = c.get('db');
  if (!db) {
    throw new ServerError('数据库未配置', 503);
  }

  // 2. 读取请求体
  const body = await c.req.json<SomeBody>();

  // 3. 读取动态路由参数
  const { id } = c.get('params');

  // 4. 业务逻辑...

  // 5. 直接返回业务数据（框架自动包 { success, data, code }）
  return { id: 1, name: 'Alice' };
}
```

### 2.3 HTTP 方法约束

通过 `export const method` 声明：

```ts
export const method = 'GET';

export const method = ['GET', 'POST']; // 允许多种方法

// 不声明则所有方法均可访问
```

### 2.4 请求体读取

```ts
const body = await c.req.json<T>();
```

### 2.5 数据库操作

使用 `c.get('db')` 获取 Drizzle ORM 实例，配合 schema 中定义的表进行操作：

```ts
import { eq, and, like, desc } from 'drizzle-orm';
import { usersTable } from '../../schema'; // 相对路径 import

// 查询
const [user] = await db.select()
  .from(usersTable)
  .where(eq(usersTable.email, email))
  .limit(1);

// 插入
const [newUser] = await db.insert(usersTable)
  .values({ email, displayName })
  .returning({ id: usersTable.id, email: usersTable.email });

// 更新
const [updated] = await db.update(usersTable)
  .set({ displayName: newName })
  .where(eq(usersTable.id, id))
  .returning();

// 删除
await db.delete(usersTable)
  .where(eq(usersTable.id, id));
```

### 2.6 动态路由参数

目录 `[id]` 对应路径参数 `:id`，通过 `c.get('params')` 获取：

```ts
export default async function handler(c: ContextWithDb) {
  const { id } = c.get('params');
  // id 为 string 类型
}
```

### 2.7 响应与错误

**HTTP 状态码恒为 200**，真实状态码只出现在 `code` 字段；前端以 `success` 和 `code` 为准。

**成功**：直接 return 业务数据，框架统一包装：

```ts
return { id: 1, email: 'a@b.com' };
// 实际响应: { "success": true, "data": { "id": 1, "email": "a@b.com" }, "code": 200 }
```

**错误码速查**：

| 场景 | 写法 | 结果 code |
|---|---|---|
| 业务错误（默认） | `throw new ServerError('消息')` | 400 |
| 自定义业务码 | `throw new ServerError('消息', 1001)` | 自定义 |
| 系统异常 | `throw new Error('...')` | 500 |
| 请求方法不符 | `method` 声明之外的请求 | 405 |
| 路径未命中 / 版本无产物 | —— | 404 |
| handler 执行超时（默认 10 秒） | —— | 503 |

```ts
import { ServerError } from '@lightfish/server/shared';

throw new ServerError('用户不存在');        // code 400
throw new ServerError('余额不足', 1001);    // code 1001
throw new Error('系统异常');                // code 500
```

### 2.8 流式响应（SSE 等）

必须**尽早 return 一个包着流的 `Response`**，让流在返回之后继续 pump：

```ts
import { streamSSE } from 'hono/streaming';

export const method = 'GET';

export default (c) =>
  streamSSE(c, async (stream) => {
    while (true) {
      await stream.writeSSE({ data: 'tick' });
      await stream.sleep(1000);
    }
  });
```

⚠️ 不要写成「先 await 整个流跑完再 return」——handler 执行有超时（默认 10 秒，超时返回 `code: 503`），只有尽早返回 `Response`，流才不受超时约束（由客户端断开与网关层超时接管）。

### 2.9 import schema 的相对路径

| 文件位置 | import 路径 |
|---|---|
| `server/router/xxx/index.ts` | `../../schema` |
| `server/router/a/b/index.ts` | `../../../schema` |
| `server/router/a/b/c/index.ts` | `../../../../schema` |

---

## 三、数据库连接与 Schema 同步

**数据库连接（必须）**：`config.databaseUrl` 或环境变量 `DATABASE_URL` 二选一；都没配置时 `dev` / `db` 命令直接报错（工具链不会自动读取 `.env`，见「项目结构速览」）。

修改 `server/schema/` 后，**必须**在项目根目录执行以下命令将变更同步到数据库：

```bash
lightfish-server db push
```

**重要规则**：
- **禁止**直接执行 `drizzle-kit` 或 `npx drizzle-kit`，其配置由 `lightfish-server` 统一管理
- `db push` 会自动创建 `{appName}` schema 命名空间，并把迁移历史写入其中的 `__drizzle_migrations` 表

---

## 四、前端调用后端 API

### 4.1 apiRequest

前端调用本地后端服务统一使用 `@lightfish/server/api` 导出的 `apiRequest`：

```ts
import { apiRequest } from '@lightfish/server/api';
```

**签名与返回类型**：

```ts
apiRequest<T = unknown>(
  path: string,                    // 以 / 开头，对应 server/router/ 下的路径
  config?: XybotApiRequestConfig   // { method?, headers?, params?, timeout?, data?, signal? }
): Promise<{
  success: boolean;
  data: T;
  message?: string;
  code: number;
}>
```

**使用示例**：

```ts
// GET 请求
const res = await apiRequest<{ id: number; name: string }>('/users');
if (res.success) {
  console.log(res.data);
}

// POST 请求
const res = await apiRequest<{ id: number }>('/auth/login', {
  method: 'POST',
  data: { email: 'a@b.com', password: '123456' },
});

// 带动态参数
const res = await apiRequest(`/users/${userId}`);
```

### 4.2 path 规则

`path` 以 `/` 开头，对应 `server/router/` 下的文件路径。无需、也不应手动拼写 `/api/{appName}/{version}` 前缀，`apiRequest` 内部自动拼接（版本取自页面注入的运行时配置，发布与回滚不影响前端代码）。

---

## 五、端到端开发流（问卷示例）

以下是一个从零到完整调用的示例，展示了 Schema → Router → Frontend 的完整链路。

### 5.1 定义 Schema

```ts
// server/schema/index.ts
import { pgSchema, integer, varchar, timestamp } from 'drizzle-orm/pg-core';

const appSchema = pgSchema('myapp');

export const surveysTable = appSchema.table("surveys", {
  id:         integer().primaryKey().generatedAlwaysAsIdentity(),
  title:      varchar({ length: 255 }).notNull(),
  createdAt:  timestamp().notNull().defaultNow(),
});
```

### 5.2 同步数据库

```bash
lightfish-server db push
# 前提：数据库连接已配置（见「三」），否则命令会报「数据库连接未配置」
```

### 5.3 写路由

```ts
// server/router/surveys/index.ts
import type { ContextWithDb } from '@lightfish/server';
import { ServerError } from '@lightfish/server/shared';
import { surveysTable } from '../../schema';

export const method = ['GET', 'POST'];

export default async function surveys(c: ContextWithDb) {
  const db = c.get('db');
  if (!db) throw new ServerError('数据库未配置', 503);

  if (c.req.method === 'POST') {
    const body = await c.req.json<{ title: string }>();
    if (!body.title?.trim()) throw new ServerError('Title is required');

    const [survey] = await db.insert(surveysTable)
      .values({ title: body.title })
      .returning();
    return survey;
  }

  const list = await db.select().from(surveysTable);
  return list;
}
```

### 5.4 前端调用

```ts
import { apiRequest } from '@lightfish/server/api';

// GET
const res = await apiRequest<{ id: number; title: string; createdAt: string }[]>('/surveys');

// POST
const res = await apiRequest<{ id: number; title: string }>('/surveys', {
  method: 'POST',
  data: { title: 'Q1 feedback' },
});
```

---

## 六、生产环境约束（dev 与线上差异）

本地 dev 是 Node.js 直接执行路由源码；线上是后端网关加载 **esbuild 产物（CJS）** 并在 `node:vm` 沙箱中执行。关键差异：

- npm 依赖默认被 esbuild **内联**进产物，纯 JS 包正常 import 即可
- 仅 `BUILD_EXTERNALS`（`drizzle-orm`、`pg`、`@lightfish/server` 及其子路径）保留为运行时 `require`
- 沙箱提供这些全局：`Buffer`、`fetch`、`URL`、`FormData`、`Response`、`ReadableStream`、`TextEncoder` / `TextDecoder`、`setTimeout` / `setInterval` / `clearTimeout`、`AbortSignal`
- `process.env` 可用但**已收窄**：仅白名单键可见（默认只有 `NODE_ENV`），不要依赖其他变量
- **不要 import `pg`**：构建能过（保留 external），线上会被沙箱以 `module "pg" is not allowed in sandbox` 拒绝——数据库一律用 `c.get('db')`
- **不可用**：`fs` 等未在白名单内的内置模块、子进程、监听端口、`import.meta`（产物为 CJS）

怀疑不一致时：`lightfish-server build` → 检查 `dist/server/` 产物中依赖是否按预期内联或保留。

---

## 常见错误速查

| 症状 | 原因与处理 |
|---|---|
| `db push` / `dev` 报「数据库连接未配置」 | config 的 `databaseUrl` 与 `DATABASE_URL` 都没配，二选一补上 |
| 线上 500：`module "xxx" is not allowed in sandbox` | import 了沙箱白名单外的模块；尤其 `pg`——构建能过、线上被拒，改用 `c.get('db')` |
| 线上 500：`Cannot find module 'xxx'` | 依赖没被内联成功，重新 `lightfish-server build` 并检查 `dist/server/` |
| 流式路由线上 503 | handler 里 await 到流结束——改为尽早 `return new Response(stream)` |
| 前端 tsc 报 TS2503 / axios 命名空间 | 升级 `@lightfish/server` ≥ 0.0.27 |

---

## 检查清单

- [ ] 数据库连接已配置（config 的 `databaseUrl` 或环境变量 `DATABASE_URL`）
- [ ] 改 schema 后在项目根执行 `lightfish-server db push`（勿直接 `drizzle-kit`）
- [ ] 路由文件必须是 `index.ts` / `index.js`（其他文件名不会被识别）
- [ ] 动态参数目录名用方括号 `[param]`
- [ ] Handler 默认导出 + `ContextWithDb` 类型标注
- [ ] 使用数据库时先 `c.get('db')` 并判空
- [ ] 请求体用 `c.req.json<T>()` 读取；动态参数用 `c.get('params')` 获取
- [ ] 成功 return 业务数据；错误 `throw new ServerError()`（错误码见 2.7 速查）
- [ ] HTTP 方法约束用 `export const method = 'METHOD'` 声明
- [ ] 流式响应尽早 `return new Response(stream)`，不要 await 到流结束
- [ ] 不 import `pg` / `fs` 等沙箱外依赖；不依赖白名单外的 `process.env`
- [ ] 前端统一用 `apiRequest` 调本地后端，`path` 以 `/` 开头
