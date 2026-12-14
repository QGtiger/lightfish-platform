/**
 * 统一业务异常类
 *
 * 在路由处理器中抛出此异常，可在 `app.onError` 中捕获并返回对应的业务 code。
 *
 * @example
 * ```ts
 * import { ServerError } from '@lightfish/server-shared';
 *
 * // 默认 400 业务错误
 * throw new ServerError('用户不存在');
 *
 * // 自定义业务码
 * throw new ServerError('余额不足', 1001);
 * ```
 */
export class ServerError extends Error {
    /**
     * 业务码，默认 400（通用业务错误）
     */
    readonly code: number;
    constructor(message: string, code?: number) {
        super(message);
        this.name = 'ServerError';
        this.code = code ?? 400;
    }
}

/**
 * 判断是否为 ServerError。
 *
 * 除 instanceof 快路径外还做鸭子判定（name + 数字 code）：这个错误会跨 vm 上下文、
 * 跨 vitest/worker 的模块实例抛出，同一文件在这些环境里可能存在多个类副本，
 * 单靠 instanceof 会漏判。
 */
export function isServerError(err: unknown): err is ServerError {
    if (err instanceof ServerError) {
        return true;
    }
    return (
        err instanceof Error &&
        err.name === 'ServerError' &&
        typeof (err as ServerError).code === 'number'
    );
}
