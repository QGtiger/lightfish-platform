import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { GatewayService } from './gateway.service';

const HTML_TYPE = 'text/html; charset=utf-8';

const errorPage = (status: number, title: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${status} ${title}</title></head><body><h1>${status} ${title}</h1></body></html>`;

/** 这些路径是网关自己的接口，不交给页面入口处理 */
export const isReservedPath = (path: string): boolean =>
  path === '/health' ||
  path.startsWith('/health/') ||
  path === '/routers' ||
  path.startsWith('/routers/') ||
  path === '/common' ||
  path.startsWith('/common/');

/**
 * 页面入口：GET 和 HEAD 请求按「域名 + 路径」找到 app，
 * 返回它的 index.html（已注入运行时配置）。其余请求交给后面的路由。
 */
@Injectable()
export class GatewayMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Http');

  constructor(private readonly gatewayService: GatewayService) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }
    // 中间件挂在通配路径上，req.path 是相对挂载点的；完整路径在 originalUrl 里
    const path = (req.originalUrl || req.url || '/').split('?')[0] || '/';
    if (isReservedPath(path)) {
      return next();
    }

    const app = await this.gatewayService.resolveApp(req.headers.host, path);
    if (!app) {
      return this.sendError(req, res, 404, 'Not Found');
    }

    const start = Date.now();
    try {
      const { html, headers } = await this.gatewayService.buildPageResponse(app);
      res.setHeader('Content-Type', HTML_TYPE);
      for (const [key, value] of Object.entries(headers)) {
        if (value) {
          res.setHeader(key, value);
        }
      }
      // Express 的 send 会自己处理 HEAD（不带正文）
      res.status(200).send(html);
      this.logger.log(`${req.method} ${req.originalUrl} 200 ${Date.now() - start}ms app=${app.id}`);
    } catch {
      // 具体原因 GatewayService 已经记过了
      return this.sendError(req, res, 502, 'Bad Gateway', app.id);
    }
  }

  private sendError(req: Request, res: Response, status: number, title: string, appId?: string): void {
    res.setHeader('Content-Type', HTML_TYPE);
    res.status(status).send(errorPage(status, title));
    this.logger.warn(`${req.method} ${req.originalUrl} ${status} ${appId ? `app=${appId}` : '没有匹配的 app'}`);
  }
}
