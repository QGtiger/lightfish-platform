import { Context } from 'hono';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * 路由定义接口
 */
export interface Route {
    /** 路由匹配模式，如 /users/:id */
    pattern: string;
    /** 对应的路由文件路径，相对于 apiDir */
    file: string;
    /** 路由参数名称数组 */
    params: string[];
}

export type RouteMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'OPTIONS' | 'HEAD';

export type RouteModule = {
    default: RouteHandler;
    method?: RouteMethod | RouteMethod[];
};

/**
 * Hono 应用环境变量类型定义
 */
export interface AppEnv {
    Variables: {
        /** 数据库实例 */
        db?: NodePgDatabase;
        /** 路由参数 */
        params: Record<string, string>;
    };
}

/**
 * 路由处理器函数类型
 */
export type RouteHandler = (c: Context<AppEnv>) => unknown | Promise<unknown>;

export type ContextWithDb = Context<AppEnv>;
