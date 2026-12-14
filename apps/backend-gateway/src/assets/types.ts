/** manifest 里的一条路由 */
export interface Route {
  /** 如 /users/:id，动态段用 :name */
  pattern: string;
  /** 对应的模块文件，相对 server/ 目录 */
  file: string;
  /** 动态参数名，顺序与 pattern 中的出现顺序一致 */
  params: string[];
}

export interface Manifest {
  routes: Route[];
}

export interface RouteModule {
  default: (c: unknown) => unknown;
  method?: string | string[];
}

/**
 * 产物获取器。路径约定：
 *   manifest: {根}/{appName}/{version}/server/manifest.json
 *   模块源码: {根}/{appName}/{version}/server/{file}
 * OSS（HTTP）与本地目录（文件系统）各有一个实现。
 */
export interface AssetFetcher {
  name: 'oss' | 'local';
  fetchManifest(appName: string, version: string): Promise<Manifest>;
  fetchSource(appName: string, version: string, file: string): Promise<string>;
}

/** 路由清单不存在：该「应用 + 版本」没有部署产物 */
export class ManifestNotFoundError extends Error {
  constructor(appName: string, version: string) {
    super(`manifest not found for ${appName}@${version}`);
    this.name = 'ManifestNotFoundError';
  }
}

/** 路由清单存在但引用的模块文件缺失：部署不一致 */
export class ModuleNotFoundError extends Error {
  constructor(appName: string, version: string, file: string) {
    super(`module ${file} not found for ${appName}@${version}`);
    this.name = 'ModuleNotFoundError';
  }
}

/** 存储拒绝访问（对象存储 403，常见于签名 URL 过期或权限变更）。
 * 与「产物不存在」区分：不算负缓存，后续请求仍回源，权限恢复后自动痊愈 */
export class StorageAccessDeniedError extends Error {
  constructor(url: string) {
    super(`storage access denied (403): ${url} —— 检查存储权限或签名是否过期`);
    this.name = 'StorageAccessDeniedError';
  }
}
