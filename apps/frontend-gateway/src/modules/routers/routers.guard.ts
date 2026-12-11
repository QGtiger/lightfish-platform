import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Environment } from '../../config/environment';

export const ADMIN_TOKEN = Symbol('ADMIN_TOKEN');

/** 长度不同直接判否，长度相同时用恒定时间比较 */
function tokenEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * 管理接口的令牌校验：请求头 Authorization: Bearer <token>，
 * 和环境变量 ADMIN_TOKEN 一致才放行。
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(ADMIN_TOKEN) private readonly token: string) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    if (!match || !tokenEquals(match[1].trim(), this.token)) {
      throw new UnauthorizedException('无效的管理令牌');
    }
    return true;
  }
}

export const adminTokenProvider = {
  provide: ADMIN_TOKEN,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Environment, true>) => config.getOrThrow('ADMIN_TOKEN'),
};
