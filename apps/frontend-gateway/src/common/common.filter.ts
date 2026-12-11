import { Catch, type ArgumentsHost, type ExceptionFilter, HttpException } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * 全局异常过滤器：错误统一成 { success: false, code, message }。
 * HTTP 状态码固定返回 200，真正的状态码放在 code 里，调用方按 success 判断。
 * 页面入口（中间件）自己返回真实的 404 / 502，不经过这里。
 */
@Catch()
export class CommonFilter implements ExceptionFilter {
  private readonly logger = new Logger(CommonFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let code = 500;
    let message = 'Internal server error';
    if (exception instanceof HttpException) {
      code = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else {
        const detail = (body as { message?: string | string[] }).message;
        message = [detail].flat().filter(Boolean).join(', ') || message;
      }
    }

    const line = `${request.method} ${request.originalUrl} ${code} ${message}`;
    if (code >= 500) {
      // 内部错误不把细节返回给调用方，只记在日志里
      this.logger.error(line, exception instanceof Error ? exception.stack : undefined);
    } else {
      this.logger.warn(line);
    }

    response.status(200).json({ success: false, code, message });
  }
}
