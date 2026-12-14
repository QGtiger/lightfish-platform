import type { Manifest, Route } from './types';

interface CompiledRoute {
  route: Route;
  regex: RegExp;
  paramNames: string[];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 把 pattern 编译成正则和参数名列表，静态段做正则转义 */
function compileRoute(route: Route): CompiledRoute {
  const paramNames: string[] = [];
  const source = route.pattern
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':') && segment.length > 1) {
        paramNames.push(segment.slice(1));
        return '([^/]+)';
      }
      return escapeRegExp(segment);
    })
    .join('/');
  return { route, regex: new RegExp(`^${source}$`), paramNames };
}

const compiledCache = new WeakMap<Manifest, CompiledRoute[]>();

/**
 * 路由匹配：静态路径优先于动态段多的路径（按动态段数量升序）。
 * 结果按 manifest 对象缓存，同一份 manifest 只编译一次。
 * 未命中返回 null。
 */
export function matchRoute(
  manifest: Manifest,
  requestPath: string,
): { route: Route; params: Record<string, string> } | null {
  let compiled = compiledCache.get(manifest);
  if (!compiled) {
    compiled = [...manifest.routes]
      .map(compileRoute)
      .sort((a, b) => a.paramNames.length - b.paramNames.length);
    compiledCache.set(manifest, compiled);
  }

  for (const { route, regex, paramNames } of compiled) {
    const match = regex.exec(requestPath);
    if (!match) {
      continue;
    }
    const params: Record<string, string> = {};
    paramNames.forEach((name, index) => {
      params[name] = decodeURIComponent(match[index + 1] ?? '');
    });
    return { route, params };
  }
  return null;
}
