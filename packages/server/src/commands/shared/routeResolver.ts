import type { Context } from 'hono';
import chokidar from 'chokidar';
import { statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cwd } from 'node:process';
import { pathToFileURL } from 'node:url';
import { matchRoute, scanRoutes } from './utils';
import type { AppEnv, Route, RouteModule } from '@lightfish/server-shared';

type DynamicRouteExecutor = (
  context: Context<AppEnv>,
  requestPath: string,
  config: {
    checkRouteModule: (routeModule: RouteModule) => void;
    appName: string;
    version: string;
  }
) => Promise<any>;

type RouteResolverOptions = {
  apiDir: string;
  resolveModule?: (filePath: string) => RouteModule | Promise<RouteModule>;
};

/**
 * 创建路由解析器：扫描路由、监听文件变更、动态执行路由模块。
 * CLI 与 Vite 插件共用，避免重复实现。
 * @returns { dynamicRouteExecutor, refresh, close }
 */
export function createRouteResolver(options: RouteResolverOptions) {
  const { apiDir, resolveModule } = options;
  let routes: Route[] = scanRoutes(apiDir);

  async function loadRouteModule(filePath: string): Promise<RouteModule> {
    if (resolveModule) {
      return resolveModule(filePath);
    }

    const fileUrl = pathToFileURL(filePath);
    fileUrl.searchParams.set('v', String(statSync(filePath).mtimeMs));
    return import(fileUrl.href) as Promise<RouteModule>;
  }

  const watcher = chokidar.watch(apiDir, {
    ignored: /node_modules/,
    persistent: true
  });

  const handleChange = (type: string, filePath: string) => {
    console.log(`[HMR] ${type}: ${relative(cwd(), filePath)}`);
    routes = scanRoutes(apiDir);
    console.log('[HMR] Routes updated!');
  };

  watcher
    .on('add', (path) => handleChange('Added', path))
    .on('change', (path) => handleChange('Changed', path))
    .on('unlink', (path) => handleChange('Deleted', path));

  console.log('[HMR] Watching for file changes...');

  const dynamicRouteExecutor: DynamicRouteExecutor = async (context, requestPath, { checkRouteModule }) => {
    const match = matchRoute(requestPath, routes);

    if (!match) {
      throw new Error(`Route ${requestPath} not found`);
    }

    const routeModule = await loadRouteModule(join(apiDir, match.route.file));
    if (!routeModule.default) {
      throw new Error(`Route module ${match.route.file} does not export a default function`);
    }

    // 检查 HTTP 方法约束
    checkRouteModule(routeModule);

    context.set('params', match.params);

    return routeModule.default(context);
  };

  return {
    dynamicRouteExecutor,
    refresh: () => {
      routes = scanRoutes(apiDir);
    },
    close: () => watcher.close(),
  };
}
