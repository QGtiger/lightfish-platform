import { describe, expect, it } from 'vitest';
import { ServerError, isServerError } from './errors';

/** 模拟「同一文件的另一个类副本」：跨 vitest/vm/worker 实例抛出的就是这个形状 */
class ForeignServerErrorCopy extends Error {
  readonly code: number;
  constructor(message: string, code: number) {
    super(message);
    this.name = 'ServerError';
    this.code = code;
  }
}

describe('ServerError 与 isServerError', () => {
  it('默认业务码 400，可自定义', () => {
    expect(new ServerError('用户不存在').code).toBe(400);
    expect(new ServerError('余额不足', 1001).code).toBe(1001);
  });

  it('本类实例被识别', () => {
    expect(isServerError(new ServerError('x'))).toBe(true);
  });

  it('其他实例（另一份类副本）也被鸭子判定识别', () => {
    const foreign = new ForeignServerErrorCopy('跨实例抛出的业务错误', 404);
    expect(foreign instanceof ServerError).toBe(false);
    expect(isServerError(foreign)).toBe(true);
  });

  it('普通 Error 不被识别', () => {
    expect(isServerError(new Error('x'))).toBe(false);
    expect(isServerError(new TypeError('x'))).toBe(false);
    expect(isServerError('ServerError 字符串')).toBe(false);
    expect(isServerError(null)).toBe(false);
  });
});
