/**
 * @lightfish/server-shared 入口
 *
 * lightfish 平台的运行时契约：API 骨架、业务错误类、沙箱契约清单与类型。
 * 后端网关与租户代码共同依赖这一份；构建期清单（external）与运行期白名单（沙箱）
 * 都从这里引用，保证「构建期能过、运行期必能载」。
 *
 * @example
 * ```ts
 * import { ServerError, buildHonoApp } from '@lightfish/server-shared';
 *
 * throw new ServerError('用户不存在', 404);
 * ```
 */

export { ServerError, isServerError } from './errors';
export { buildHonoApp } from './honoServer';
export type { SkeletonLogger } from './honoServer';
export { serveApp } from './serve';
export { createHonoApp } from './createHonoApp';
export type { CreateHonoAppConfig } from './createHonoApp';
export {
  BUILD_EXTERNALS,
  SANDBOX_MODULES,
  ALLOWED_BUILTINS,
  SANDBOX_REQUIRE_MAP,
} from './contract';
export type {
  AppEnv,
  Route,
  RouteModule,
  RouteHandler,
  RouteMethod,
  ContextWithDb,
} from './types';
export type { BuildAppConfig, BuiltApp } from './honoServer';
