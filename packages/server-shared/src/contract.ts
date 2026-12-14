/**
 * 平台运行时契约清单：构建侧与沙箱侧共同引用的唯一来源。
 *
 * pg 在两份清单中的差异是有意的：
 * - BUILD_EXTERNALS 含 pg：避免 esbuild 打包 pg 的原生/可选依赖，租户 import pg 时
 *   产物保留裸 require('pg')；
 * - SANDBOX_MODULES 不含 pg：租户不得自建数据库连接池（统一用网关注入的 c.get('db')），
 *   产物里的裸 require('pg') 会在运行时被沙箱以明确的报错拒绝。
 */
export const BUILD_EXTERNALS = ['drizzle-orm', 'pg', '@lightfish/server'] as const;

export const SANDBOX_MODULES = ['drizzle-orm', '@lightfish/server'] as const;

export const ALLOWED_BUILTINS = ['path', 'crypto', 'util', 'stream', 'buffer'] as const;

/**
 * 沙箱内模块 ID → 宿主真实模块的映射。
 * 租户产物引用的是旧包名（@lightfish/server），网关进程里只装拆分后的契约包，
 * 按这张表把 require 转发到宿主模块。其余子路径不在沙箱出现，落白名单拒绝。
 */
export const SANDBOX_REQUIRE_MAP: Record<string, string> = {
  '@lightfish/server': '@lightfish/server-shared',
  '@lightfish/server/shared': '@lightfish/server-shared',
};
