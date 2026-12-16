import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LRUCache } from 'lru-cache';
import type { Environment } from '../../config/environment';
import { RoutersService } from '../routers/routers.service';
import type { RouteAppSnapshot } from '../routers/routers.types';
import { injectRouterAppConfig } from './gateway.inject';
import { matchRouterApp } from './gateway.match';

/** 页面入口要返回给浏览器的完整 HTML */
export interface PageResponse {
  html: string;
  headers: Record<string, string>;
}

/**
 * 页面入口的核心逻辑：找到 app，取它的 index.html，注入运行时配置。
 * 同一个版本的 index.html 地址内容不会变，所以按地址长期缓存，只在第一次取时请求上游。
 */
@Injectable()
export class GatewayService {
  private readonly logger = new Logger(GatewayService.name);
  private readonly timeoutMs: number;
  /** SERVER_API 注入兜底值：app.config 未配置时使用（新发布的 app 常没有 config） */
  private readonly serverApi: string;
  /** 地址 → index.html 原文，最近最少使用的先淘汰。HTML_CACHE_MAX 为 0 时不建，等于不缓存 */
  private readonly cache: LRUCache<string, string> | undefined;
  /** 正在请求中的地址，并发请求同一个地址时只发一次 */
  private readonly pending = new Map<string, Promise<string>>();

  constructor(
    private readonly routersService: RoutersService,
    config: ConfigService<Environment, true>,
  ) {
    this.timeoutMs = config.getOrThrow('FETCH_TIMEOUT_MS');
    this.serverApi = config.getOrThrow('SERVER_API');
    // lru-cache 不接受 max 为 0，所以这里判断一下
    const max = config.getOrThrow('HTML_CACHE_MAX');
    this.cache = max > 0 ? new LRUCache({ max }) : undefined;
  }

  /** 按域名和路径找到 app，找不到返回 undefined */
  async resolveApp(host: string | undefined, pathname: string): Promise<RouteAppSnapshot | undefined> {
    return matchRouterApp(await this.routersService.getSnapshot(), host, pathname);
  }

  /** 取 app 当前版本的 index.html，注入运行时配置 */
  async buildPageResponse(app: RouteAppSnapshot): Promise<PageResponse> {
    const html = await this.getIndexHtml(app.ossIndexUrl);
    return {
      html: injectRouterAppConfig(html, {
        // SERVER_API 兜底在前：app.config 显式配置的值（老 app 都带）可覆盖它
        SERVER_API: this.serverApi,
        ...app.config,
        version: app.currentVersion,
        appName: app.id,
      }),
      headers: app.headers,
    };
  }

  private getIndexHtml(url: string): Promise<string> {
    // get 会把命中的条目记为最近使用，淘汰时不会先淘汰它
    const cached = this.cache?.get(url);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }

    let task = this.pending.get(url);
    if (!task) {
      // 并发请求同一个地址时只发一次请求
      task = this.fetchIndexHtml(url).finally(() => this.pending.delete(url));
      this.pending.set(url, task);
    }
    return task;
  }

  private async fetchIndexHtml(url: string): Promise<string> {
    const start = Date.now();
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        headers: { Accept: 'text/html,application/xhtml+xml,*/*' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        throw new Error(`上游返回 ${response.status}`);
      }
      const html = await response.text();
      this.logger.log(`拉取 index.html ${Date.now() - start}ms ${url}`);
      this.cache?.set(url, html);
      return html;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`拉取 index.html 失败 ${url}：${reason}`);
      throw error;
    }
  }
}
