import { parseManifest } from './local';
import {
  ManifestNotFoundError,
  ModuleNotFoundError,
  StorageAccessDeniedError,
  type AssetFetcher,
  type Manifest,
} from './types';

/**
 * 对象存储实现（OSS_BASE_URL）。经 HTTP 拉取，路径约定与本地目录一致：
 *   {baseUrl}/{appName}/{version}/server/manifest.json
 *   {baseUrl}/{appName}/{version}/server/{file}
 */
export function createOssFetcher(baseUrl: string, fetchTimeoutMs: number): AssetFetcher {
  const root = baseUrl.replace(/\/+$/, '');

  async function fetchText(url: string, notFound: () => Error): Promise<string> {
    let response: Response;
    try {
      response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(fetchTimeoutMs),
        headers: { Accept: 'application/json,text/plain,*/*' },
      });
    } catch (error) {
      // 超时和网络错误不属于「不存在」，向上抛原始错误
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error(`fetch timeout: ${url}`);
      }
      throw error;
    }
    if (response.status === 404) {
      throw notFound();
    }
    // 403 = 存储拒绝访问（签名过期/权限变更）：不是产物缺失，不进负缓存，
    // 错误信息提示权限/签名，与 404 的「无产物」区分开（见 StorageAccessDeniedError）
    if (response.status === 403) {
      throw new StorageAccessDeniedError(url);
    }
    if (!response.ok) {
      throw new Error(`fetch ${url} failed: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }

  return {
    name: 'oss',

    async fetchManifest(appName: string, version: string): Promise<Manifest> {
      const url = `${root}/${appName}/${version}/server/manifest.json`;
      const content = await fetchText(url, () => new ManifestNotFoundError(appName, version));
      return parseManifest(content, appName, version);
    },

    async fetchSource(appName: string, version: string, file: string): Promise<string> {
      const url = `${root}/${appName}/${version}/server/${file}`;
      return fetchText(url, () => new ModuleNotFoundError(appName, version, file));
    },
  };
}
