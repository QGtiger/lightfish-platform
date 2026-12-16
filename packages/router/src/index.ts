import { createElement, useEffect, type ComponentType, type ReactNode } from "react";
import { useOutlet, type RouteObject } from "react-router-dom";

/** 页面元信息配置 —— 目前仅支持 title，后续可扩展 description、meta tags 等。 */
export interface PageSettings {
  title?: string;
}

/** 文件路由页面组件的类型签名 —— 接收 Record<string, unknown> 作为 props。 */
export type FileRouteComponent = ComponentType<Record<string, unknown>>;

/** 通过 import.meta.glob 导入的页面模块结构 —— 模块的 default 导出必须是一个 React 组件。 */
export interface FileRouteModule {
  default?: FileRouteComponent;
}

/** 通过 import.meta.glob 导入的 settings 模块结构 —— default 导出是当前目录的 PageSettings。 */
export interface FileRouteSettingsModule {
  default?: PageSettings;
}

export interface CreateFileRoutesOptions {
  /**
   * 页面模块映射。
   * 宿主项目通过 Vite 的 import.meta.glob 传入，key 是相对于项目的文件路径，value 是模块的 default 导出。
   * 示例: import.meta.glob('/src/pages/**\/*.tsx', { eager: true })
   */
  pages: Record<string, FileRouteModule>;

  /**
   * layout 模块映射（可选）。
   * key 的路径需要指向 layout.tsx 文件，value 的 default 导出是一个 React 布局组件。
   * 布局组件接收 children 或通过 useOutlet() 渲染子路由。
   */
  layouts?: Record<string, FileRouteModule>;

  /** 404 页面模块映射（可选）。 */
  notFounds?: Record<string, FileRouteModule>;

  /** 页面 settings 配置映射（可选）。key 指向 settings.tsx，value 的 default 导出是 PageSettings。 */
  settings?: Record<string, FileRouteSettingsModule>;

  /** 页面文件所在的根目录，默认 "/src/pages"。会从页面文件的绝对路径中去掉此前缀。 */
  rootDir?: string;

  /**
   * 需要忽略的目录名列表。路径中包含这些名称的页面文件不会被注册为路由。
   * 默认忽略 ["components", "models"]，允许将辅助模块就近放在页面目录下而不产生路由。
   */
  ignoredSegmentNames?: string[];

  /** 全局公共布局组件。当某个目录没有 layout.tsx 时，会用此组件包裹。 */
  commonLayout?: FileRouteComponent;

  /** 全局公共 404 组件。当某个目录没有自己的 404.tsx 时，用此组件兜底。 */
  commonNotFound?: FileRouteComponent;
}

/** 默认布局组件 —— 直接通过 react-router-dom 的 useOutlet 渲染子路由。 */
function DefaultLayout({ children }: { children?: ReactNode }) {
  const outlet = useOutlet();
  return children ?? outlet;
}

/** 默认 404 组件 —— 返回空节点，由外层或公共 NotFound 兜底。 */
function DefaultNotFound() {
  return null;
}

/** 去掉 rootDir 末尾多余的斜杠，确保路径拼接时一致性。 */
function normalizeRootDir(rootDir: string): string {
  return rootDir.replace(/\/+$/, "");
}

/**
 * 将 Windows 反斜杠路径统一转换为 POSIX 正斜杠路径。
 * 确保 import.meta.glob 在跨平台下返回的路径 key 行为一致。
 */
function normalizeModulePath(path: string): string {
  return path.replaceAll("\\", "/");
}

/**
 * 将文件路由中的动态段语法转换为 react-router-dom 的路径参数语法。
 * "[id]"    -> ":id"
 * "[teamId]-[userId]" -> ":teamId-:userId"
 */
export function routeSegmentToPath(segment: string): string {
  return segment.replace(/\[(.*?)\]/g, ":$1");
}

/**
 * 高阶组件：用 PageSettings 包装页面组件。
 * 挂载时根据 settings.title 设置 document.title；同时将 settings 作为额外 props 透传给页面组件。
 */
function withPageSettings(
  PageComponent: FileRouteComponent,
  settings?: PageSettings,
): FileRouteComponent {
  if (!settings) {
    return PageComponent;
  }

  return function PageSettingsWrapper(props: Record<string, unknown>) {
    useEffect(() => {
      if (settings.title) {
        document.title = settings.title;
      }
    }, []);

    return createElement(PageComponent, { ...settings, ...props });
  };
}

/** 将组件转换为 ReactElement 的工具函数。组件为 undefined 时返回 null。 */
function toElement(Component?: FileRouteComponent): ReactNode {
  return Component ? createElement(Component) : null;
}

/** 判断页面文件路径是否包含需要忽略的目录名。用于过滤 components/、models/ 等目录。 */
function hasIgnoredSegment(path: string, ignoredSegmentNames: string[]): boolean {
  const segments = new Set(normalizeModulePath(path).split("/"));
  return ignoredSegmentNames.some((segmentName) => segments.has(segmentName));
}

/**
 * 从页面文件的完整路径中提取路由段列表。
 * 例如 "/src/pages/users/[id]/index.tsx" -> ["users", "[id]"]
 *
 * 处理逻辑：
 * 1. 去掉 rootDir 前缀
 * 2. 去掉末尾的 /index.tsx
 * 3. 按 "/" 切分，过滤空段
 */
function routePartsFromPagePath(pagePath: string, rootDir: string): string[] {
  const normalizedPath = normalizeModulePath(pagePath);
  const normalizedRoot = normalizeRootDir(normalizeModulePath(rootDir));
  const relativePath = normalizedPath.startsWith(`${normalizedRoot}/`)
    ? normalizedPath.slice(normalizedRoot.length + 1)
    : normalizedPath;

  return relativePath.replace(/(^|\/)index\.tsx$/, "").split("/").filter(Boolean);
}

/** 用 rootDir 和路由段列表拼接出相对于项目的模块查找路径。 */
function buildRelativePath(rootDir: string, parts: string[]): string {
  return [normalizeRootDir(rootDir), ...parts].join("/");
}

/**
 * 在 routes 数组中查找（或创建）匹配 routePath 的路由对象。
 *
 * "查找或创建"模式：
 * - 如果兄弟目录下已注册过同一 path 的 route，则复用该 route 并追加 children。
 * - 否则新建一个 route，自动附带一个 index child 用于渲染 PageComponent。
 * - 如果提供了 NotFoundComponent，会追加一个 path: "*" 的 fallback child。
 */
function ensureRoute(
  routes: RouteObject[],
  routePath: string,
  LayoutComponent: FileRouteComponent,
  PageComponent?: FileRouteComponent,
  NotFoundComponent?: FileRouteComponent,
): RouteObject {
  const handledPath = routeSegmentToPath(routePath);
  let route = routes.find((item) => item.path === handledPath);

  if (!route) {
    route = {
      path: handledPath,
      element: toElement(LayoutComponent),
      children: [
        {
          index: true,
          element: toElement(PageComponent),
        },
      ],
    };

    if (NotFoundComponent) {
      route.children?.push({
        path: "*",
        element: toElement(NotFoundComponent),
      });
    }

    routes.unshift(route);
  }

  return route;
}

/**
 * 核心函数：将 Vite import.meta.glob 导入的页面模块映射转换为 react-router-dom 的 RouteObject 数组。
 *
 * 工作流程：
 * 1. 合并用户配置（options）与默认值。
 * 2. 创建根路由（path: ""），挂载公共 Layout / NotFound。
 * 3. 遍历 pages 中的每个入口文件：
 *    a. 跳过包含 ignoredSegmentNames 中目录名的路径
 *    b. 将文件路径解析为路由段列表（routePartsFromPagePath）
 *    c. 递归 walk 构建路由树，每层检查对应的 layout、404、settings 并注册
 */
export function createFileRoutes(options: CreateFileRoutesOptions): RouteObject[] {
  const {
    pages,
    layouts = {},
    notFounds = {},
    settings = {},
    rootDir = "/src/pages",
    ignoredSegmentNames = ["components", "models"],
    commonLayout = DefaultLayout as FileRouteComponent,
    commonNotFound = DefaultNotFound,
  } = options;

  const resultRoutes: RouteObject[] = [];

  /**
   * 为给定目录路径创建（或匹配）一级路由。
   * 每个目录可能同时贡献：
   * - index.tsx  → 页面组件（page）
   * - layout.tsx → 布局组件（layout）
   * - 404.tsx    → 404 组件（not found）
   * - settings.tsx → 页面元信息（settings）
   */
  function createRoute(relativePath: string, routePath: string, routes: RouteObject[] = []) {
    const pageUrl = `${relativePath}/index.tsx`;
    const layoutUrl = `${relativePath}/layout.tsx`;
    const notFoundUrl = `${relativePath}/404.tsx`;
    const settingsUrl = `${relativePath}/settings.tsx`;

    const LayoutComponent = layouts[layoutUrl]?.default ?? commonLayout;
    const rawPageComponent = pages[pageUrl]?.default ?? commonNotFound;
    const PageComponent = withPageSettings(rawPageComponent, settings[settingsUrl]?.default);
    const NotFoundComponent = notFounds[notFoundUrl]?.default;

    return ensureRoute(routes, routePath, LayoutComponent, PageComponent, NotFoundComponent);
  }

  // 先创建根路由（path: ""），作为整个路由树的入口。
  const rootRoute = createRoute(rootDir, "", resultRoutes);

  /**
   * 沿目录层级递归创建子路由，保持和 pages 文件系统结构一致。
   * 每次处理一个路径段，将其作为 child 挂到上一级 route 的 children 下。
   */
  function walk(parentParts: string[], parts: string[], routes: RouteObject[] = []) {
    if (!parts.length) {
      return;
    }

    const [segment, ...restParts] = parts;
    const currentParts = [...parentParts, segment];
    const route = createRoute(buildRelativePath(rootDir, currentParts), segment, routes);

    walk(currentParts, restParts, route.children);
  }

  Object.keys(pages)
    .filter((key) => !hasIgnoredSegment(key, ignoredSegmentNames))
    .forEach((key) => {
      walk([], routePartsFromPagePath(key, rootDir), rootRoute.children);
    });

  return resultRoutes;
}
