import type { RouteApp } from '../routers/routers.types';

/** 去掉查询串，补上开头的斜杠，去掉结尾的斜杠 */
export function normalizePath(p: string): string {
  let s = (p.split('?')[0] ?? '') || '/';
  if (!s.startsWith('/')) {
    s = `/${s}`;
  }
  if (s.length > 1 && s.endsWith('/')) {
    s = s.slice(0, -1);
  }
  return s || '/';
}

/** 去掉端口并转小写，兼容 [::1]:3000 这种带方括号的 IPv6，以及不带方括号的 ::1 */
export function normalizeHost(host: string | undefined): string {
  const h = (host ?? '').trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end === -1 ? h : h.slice(1, end);
  }
  // 最多一个冒号说明是域名或 IPv4，冒号后面是端口；
  // 冒号更多又不带方括号的只能是 IPv6 本身，原样返回
  return h.indexOf(':') === h.lastIndexOf(':') ? (h.split(':')[0] ?? '') : h;
}

/**
 * 在启用的 app 里按「域名 + 路径前缀」匹配，多条命中时更具体的那条优先：
 * 路径更长的优先，路径一样长时绑定了域名的优先，再相同则排在前面的优先。
 * 域名和路径都没绑定的 app 不参与匹配。
 */
export function matchRouterApp<T extends RouteApp>(
  apps: T[],
  host: string | undefined,
  pathname: string,
): T | undefined {
  const hostNorm = normalizeHost(host);
  const pathNorm = normalizePath(pathname);

  let best: T | undefined;
  let bestScore = -1;
  for (const app of apps) {
    if (!app.enabled || (!app.domain && !app.path)) {
      continue;
    }
    if (app.domain && normalizeHost(app.domain) !== hostNorm) {
      continue;
    }
    if (app.path) {
      const base = normalizePath(app.path);
      if (pathNorm !== base && !pathNorm.startsWith(`${base}/`)) {
        continue;
      }
    }
    const score = (app.path?.length ?? 0) * 10 + (app.domain ? 1 : 0);
    if (score > bestScore) {
      best = app;
      bestScore = score;
    }
  }
  return best;
}
