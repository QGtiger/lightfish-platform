import { LRUCache } from 'lru-cache';
import {
  ManifestNotFoundError,
  type AssetFetcher,
  type Manifest,
} from './types';
import type { Logger } from '../trace/logger';

export interface AssetStoreOptions {
  manifestCacheMax: number;
  /** 模块源码缓存条数上限（编译后的模块缓存在沙箱执行器里） */
  sourceCacheMax: number;
  /** manifest 缺失的负缓存时长（毫秒），0 表示不缓存 */
  negativeCacheTtlMs: number;
}

/**
 * 产物存储的缓存层：
 * - manifest：LRU + 并发去重 + 缺失负缓存（防随机版本号反复回源）
 * - 模块源码：LRU + 并发去重（编译后的 exports 由沙箱执行器再缓存一层）
 */
export class AssetStore {
  // 字段初始化器跑在构造参数赋值之前，缓存的创建放在构造函数体里
  private readonly manifestCache: LRUCache<string, Manifest>;
  private readonly sourceCache: LRUCache<string, string>;
  private readonly negativeCache: LRUCache<string, true>;
  private readonly pendingManifest = new Map<string, Promise<Manifest>>();
  private readonly pendingSource = new Map<string, Promise<string>>();

  constructor(
    private readonly fetcher: AssetFetcher,
    private readonly options: AssetStoreOptions,
    private readonly logger: Logger,
  ) {
    this.manifestCache = new LRUCache<string, Manifest>({ max: options.manifestCacheMax });
    this.sourceCache = new LRUCache<string, string>({ max: options.sourceCacheMax });
    this.negativeCache = new LRUCache<string, true>(
      options.negativeCacheTtlMs > 0 ? { max: 2000, ttl: options.negativeCacheTtlMs } : { max: 1 },
    );
  }

  /** manifest 是否已在缓存中（用于测试和诊断） */
  isManifestCached(appName: string, version: string): boolean {
    return this.manifestCache.has(`${appName}:${version}`);
  }

  /** manifest 缺失是否在负缓存中 */
  isNegativelyCached(appName: string, version: string): boolean {
    return this.negativeCache.has(`${appName}:${version}`);
  }

  async getManifest(appName: string, version: string): Promise<Manifest> {
    const key = `${appName}:${version}`;

    const cached = this.manifestCache.get(key);
    if (cached) {
      return cached;
    }
    if (this.negativeCache.get(key)) {
      throw new ManifestNotFoundError(appName, version);
    }

    let pending = this.pendingManifest.get(key);
    if (!pending) {
      pending = this.fetcher
        .fetchManifest(appName, version)
        .then((manifest) => {
          this.manifestCache.set(key, manifest);
          return manifest;
        })
        .catch((error: unknown) => {
          if (error instanceof ManifestNotFoundError && this.options.negativeCacheTtlMs > 0) {
            this.negativeCache.set(key, true);
            this.logger.warn(`manifest 缺失（负缓存 ${key}）`);
          }
          throw error;
        })
        .finally(() => {
          this.pendingManifest.delete(key);
        });
      this.pendingManifest.set(key, pending);
    }
    return pending;
  }

  async getSource(appName: string, version: string, file: string): Promise<string> {
    const key = `${appName}:${version}:${file}`;

    const cached = this.sourceCache.get(key);
    if (cached) {
      return cached;
    }

    let pending = this.pendingSource.get(key);
    if (!pending) {
      pending = this.fetcher
        .fetchSource(appName, version, file)
        .then((source) => {
          this.sourceCache.set(key, source);
          return source;
        })
        .finally(() => {
          this.pendingSource.delete(key);
        });
      this.pendingSource.set(key, pending);
    }
    return pending;
  }
}
