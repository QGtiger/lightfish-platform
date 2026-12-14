import { readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { Route } from '@lightfish/server-shared';


/**
 * 扫描指定目录下的路由文件
 * @param dir 要扫描的目录
 * @param baseDir 基准目录（用于计算相对路径）
 * @returns 扫描到的路由数组
 */
export function scanRoutes(dir: string, baseDir: string = dir): Route[] {
  const routes: Route[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      routes.push(...scanRoutes(fullPath, baseDir));
    } else if (stat.isFile() && (entry === 'index.ts' || entry === 'index.js')) {
      const relativeFilePath = relative(baseDir, fullPath).replace(/\\/g, '/');
      let relativePath = relativeFilePath.replace(extname(fullPath), '');

      if (relativePath === 'index') {
        relativePath = '';
      } else if (relativePath.endsWith('/index')) {
        relativePath = relativePath.slice(0, -6);
      }

      const paramNames: string[] = [];
      const pattern = relativePath.replace(/\[([^\]]+)\]/g, (_, name) => {
        paramNames.push(name);
        return ':' + name;
      });

      routes.push({
        pattern: '/' + pattern,
        file: relativeFilePath,
        params: paramNames
      });
    }
  }

  return routes;
}

/**
 * 匹配请求路径到路由
 * @param requestPath 请求路径，如 /users/123
 * @param routes 路由数组
 * @returns 匹配到的路由和参数，未匹配到则返回 null
 */
interface ProcessedRoute {
  route: Route;
  regex: RegExp;
}

const processedCache = new WeakMap<Route[], ProcessedRoute[]>();

function getProcessedRoutes(routes: Route[]): ProcessedRoute[] {
  let processed = processedCache.get(routes);
  if (processed) return processed;

  processed = [...routes]
    .sort((a, b) => {
      const aCount = (a.pattern.match(/:/g) || []).length;
      const bCount = (b.pattern.match(/:/g) || []).length;
      return aCount - bCount;
    })
    .map((r) => ({
      route: r,
      regex: new RegExp('^' + r.pattern.replace(/:([^/]+)/g, '([^/]+)') + '$'),
    }));

  processedCache.set(routes, processed);
  return processed;
}

export function matchRoute(requestPath: string, routes: Route[]): { route: Route; params: Record<string, string> } | null {
  const processed = getProcessedRoutes(routes);

  for (const { route, regex } of processed) {
    const match = requestPath.match(regex);

    if (match) {
      const params: Record<string, string> = {};
      route.params.forEach((name, i) => {
        params[name] = match[i + 1];
      });
      return { route, params };
    }
  }

  return null;
}