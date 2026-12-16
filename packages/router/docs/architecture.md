# @lightfish/router 架构说明

## 工作流程

```
pages glob 模块映射
       │
       ▼
  过滤 ignoredSegmentNames
       │
       ▼
  路径解析 routePartsFromPagePath
  "/src/pages/users/[id]/index.tsx" → ["users", "[id]"]
       │
       ▼
  递归 walk 构建路由树
  每层调用 createRoute 检查 layout / 404 / settings
       │
       ▼
  ensureRoute 查找或创建
  同一 path 复用 route，追加 children
       │
       ▼
  输出 RouteObject[]
```

## 核心模块

### `routePartsFromPagePath(pagePath, rootDir): string[]`

从文件全路径中提取路由段列表。处理步骤：

1. 统一路径分隔符（Windows `\` → POSIX `/`）
2. 去掉 `rootDir` 前缀，得到相对于 rootDir 的路径
3. 去掉末尾的 `/index.tsx`
4. 按 `/` 切分，过滤空段

```
输入: "/src/pages/users/[id]/index.tsx", rootDir="/src/pages"
输出: ["users", "[id]"]
```

### `ensureRoute(routes, routePath, LayoutComponent, PageComponent, NotFoundComponent): RouteObject`

"查找或创建"模式：

- 遍历 routes 数组，按 `routePath`（已转换动态段）查找已有 route
- 找到 → 复用
- 未找到 → 新建 route，结构如下：

```ts
{
  path: handledPath,
  element: <LayoutComponent />,
  children: [
    { index: true, element: <PageComponent /> },
    ...(NotFoundComponent ? [{ path: "*", element: <NotFoundComponent /> }] : []),
  ],
}
```

新建的 route 通过 `routes.unshift()` 插入，保证根路由（`""`）始终在数组头部。

### `createRoute(relativePath, routePath, routes): RouteObject`

为某个目录创建单级路由。从目录路径构造 4 个文件 URL 并查找对应的模块：

- `{relativePath}/index.tsx` → PageComponent
- `{relativePath}/layout.tsx` → LayoutComponent
- `{relativePath}/404.tsx` → NotFoundComponent
- `{relativePath}/settings.tsx` → PageSettings（用于设置 document.title）

模块不存在时回退到 `commonLayout` / `commonNotFound` 等默认值。

### `walk(parentParts, parts, routes)`

沿路由段列表递归，逐层调用 `createRoute` 构建子路由树。每层处理一个 segment，将结果 route 挂到上一级的 `children` 下。

### `withPageSettings(PageComponent, settings): FileRouteComponent`

高阶组件包装器。如果提供了 settings，则返回一个 wrapper 组件：

- 挂载时执行 `useEffect` 设置 `document.title`
- 将 settings 作为额外 props 传递给原始 PageComponent

## 路由合并策略

当多个页面文件位于不同目录但共享同一层 path 时（例如 `users/index.tsx` 和 `users/profile/index.tsx` 都经过 `users` 段），`ensureRoute` 会复用第一个文件创建的 `users` route，后续文件只追加 children 到该 route 下。

```
src/pages/
├── users/
│   └── index.tsx        # 创建 route path="users"
└── users/
    └── profile/
        └── index.tsx    # 复用到 route path="users"，追加 profile child
```

这意味着路由注册顺序不影响最终结构——不会出现后注册的路由覆盖先注册的路由的问题。
