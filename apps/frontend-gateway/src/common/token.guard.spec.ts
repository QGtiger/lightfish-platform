import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { ACCEPT_UPLOAD_TOKEN_KEY, IS_PUBLIC_KEY } from './auth.decorators';
import { TokenGuard } from './token.guard';

const ADMIN = 'admin-secret';
const UPLOAD = 'upload-secret';
const DENIED = '无效的管理令牌';

/** 标记名 -> 是否标了。没出现的标记当作没标 */
type Marks = Partial<Record<string, boolean>>;

/**
 * 发起一次请求并返回「执行校验」的函数。
 * uploadToken 是配置的上传令牌（undefined 表示没配），headers 是请求头，marks 是控制器类或方法上的标记
 */
const attemptWith = (uploadToken: string | undefined, headers: Record<string, string>, marks: Marks = {}) => {
  const reflector = { getAllAndOverride: (key: string) => marks[key] } as unknown as Reflector;
  const context = {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => ({ headers, url: '/routers/document/read?token=admin-secret', query: {} }),
    }),
  } as unknown as ExecutionContext;
  const guard = new TokenGuard(reflector, ADMIN, uploadToken);
  return () => guard.canActivate(context);
};

/** 上传令牌已配置时的请求 */
const attempt = (headers: Record<string, string>, marks: Marks = {}) => attemptWith(UPLOAD, headers, marks);

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const ACCEPT_UPLOAD: Marks = { [ACCEPT_UPLOAD_TOKEN_KEY]: true };
const PUBLIC: Marks = { [IS_PUBLIC_KEY]: true };

describe('TokenGuard', () => {
  it('带管理令牌的请求通过，接口不需要任何标记', () => {
    expect(attempt(bearer(ADMIN))()).toBe(true);
    expect(attempt(bearer(ADMIN), ACCEPT_UPLOAD)()).toBe(true);
  });

  it('令牌缺失、不是 Bearer 格式、或和配置不一致时拒绝', () => {
    expect(attempt({})).toThrow(UnauthorizedException);
    expect(attempt({ authorization: ADMIN })).toThrow(DENIED);
    expect(attempt({ authorization: `Basic ${ADMIN}` })).toThrow(DENIED);
    expect(attempt(bearer('wrong-secret'))).toThrow(DENIED);
  });

  it('令牌只认请求头：放在查询参数里不生效', () => {
    // 假请求的 url 里带着 ?token=admin-secret，但没有 Authorization 头
    expect(attempt({})).toThrow(DENIED);
  });

  it('标了 @Public() 的接口不需要令牌', () => {
    expect(attempt({}, PUBLIC)()).toBe(true);
  });

  it('上传令牌不能调没标 @AcceptUploadToken() 的接口（管理接口）', () => {
    expect(attempt(bearer(UPLOAD))).toThrow(DENIED);
  });

  it('标了 @AcceptUploadToken() 的接口，上传令牌和管理令牌都能过', () => {
    expect(attempt(bearer(UPLOAD), ACCEPT_UPLOAD)()).toBe(true);
    expect(attempt(bearer(ADMIN), ACCEPT_UPLOAD)()).toBe(true);
  });

  it('没配上传令牌时只认管理令牌，别的值都过不了', () => {
    expect(attemptWith(undefined, bearer(UPLOAD), ACCEPT_UPLOAD)).toThrow(DENIED);
    expect(attemptWith(undefined, bearer(''), ACCEPT_UPLOAD)).toThrow(DENIED);
    expect(attemptWith(undefined, bearer(ADMIN), ACCEPT_UPLOAD)()).toBe(true);
  });
});
