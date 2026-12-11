import { CallHandler, type ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import type { Request } from 'express';

/** 全局拦截器：接口的成功响应统一包成 { success, data, code }，并记一行请求日志 */
@Injectable()
export class CommonInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Http');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const start = Date.now();

    return next.handle().pipe(
      map((data) => {
        this.logger.log(`${request.method} ${request.originalUrl} ${Date.now() - start}ms`);
        return { success: true, data, code: 200 };
      }),
    );
  }
}
