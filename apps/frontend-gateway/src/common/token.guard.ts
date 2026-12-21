import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Environment } from '../config/environment';
import { ACCEPT_UPLOAD_TOKEN_KEY, IS_PUBLIC_KEY } from './auth.decorators';

export const ADMIN_TOKEN = Symbol('ADMIN_TOKEN');
export const UPLOAD_TOKEN = Symbol('UPLOAD_TOKEN');

/** 未配置的令牌不匹配任何值；长度不同直接判否，长度相同时用恒定时间比较 */
function tokenEquals(presented: string, configured: string | undefined): boolean {
  if (!configured) {
    return false;
  }
  const left = Buffer.from(presented);
  const right = Buffer.from(configured);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * 接口层的令牌校验（全局守卫）：请求头 Authorization: Bearer <token>。
 * 控制器层的接口默认都要带管理令牌 ADMIN_TOKEN；标了 @Public() 的免令牌，
 * 标了 @AcceptUploadToken() 的还接受上传令牌 UPLOAD_TOKEN。
 */
@Injectable()
export class TokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ADMIN_TOKEN) private readonly adminToken: string,
    @Inject(UPLOAD_TOKEN) private readonly uploadToken: string | undefined,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    // 令牌只认请求头：查询参数会进访问日志，不放令牌
    const request = context.switchToHttp().getRequest<Request>();
    const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
    const presented = match?.[1].trim();
    if (presented && this.matches(presented, targets)) {
      return true;
    }
    throw new UnauthorizedException('无效的管理令牌');
  }

  /** 管理令牌到处都认；上传令牌只在标了 @AcceptUploadToken() 的接口上认 */
  private matches(presented: string, targets: Function[]): boolean {
    if (tokenEquals(presented, this.adminToken)) {
      return true;
    }
    const acceptUploadToken = this.reflector.getAllAndOverride<boolean>(ACCEPT_UPLOAD_TOKEN_KEY, targets);
    return acceptUploadToken === true && tokenEquals(presented, this.uploadToken);
  }
}

export const adminTokenProvider = {
  provide: ADMIN_TOKEN,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Environment, true>) => config.getOrThrow('ADMIN_TOKEN'),
};

/** 上传令牌是可选项：没配置时为 undefined，接口层只认管理令牌 */
export const uploadTokenProvider = {
  provide: UPLOAD_TOKEN,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Environment, true>) => config.get('UPLOAD_TOKEN'),
};
