import { Context, Hono } from "hono";
import { cors } from "hono/cors";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import type { AppEnv, RouteModule } from "./types";
import { isServerError, ServerError } from "./errors";

/**
 * 将处理器返回值转换为标准响应格式
 * @param c Hono 上下文对象
 * @param result 处理器返回的结果
 * @returns 标准化的 Response 对象
 */
function toResponse(
  c: { json: (data: unknown) => Response },
  result: unknown
): Response {
  if (result instanceof Response) {
    return result;
  }
  return c.json({
    success: true,
    data: result,
    code: 200,
  });
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 骨架内部日志的最小出口：宿主（网关 / CLI / Vite 插件）注入统一出口 */
export type SkeletonLogger = {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
};

export type BuildAppConfig = {
  databaseUrl: string;

  /** CORS 允许的来源，默认 '*'（保持既有行为） */
  cors?: { origin?: string };

  /** 骨架内部日志出口；未注入时回落 console（保持既有行为） */
  logger?: SkeletonLogger;

  /** 数据库连接池异步错误回调（空闲 client 崩溃等），未提供时仅记录日志 */
  onDatabaseError?: (error: Error) => void;
  onRequest?: (context: Context<AppEnv>) => void | Promise<void>;
  onResponse?: (context: Context<AppEnv>, response: Response) => void | Promise<void>;

  dynamicRouteExecutor: (
    context: Context<AppEnv>,
    requestPath: string,
    config: {
      checkRouteModule: (routeModule: RouteModule) => void;
      appName: string;
      version: string
    }
  ) => Promise<any>;
};

export type BuiltApp = {
  app: Hono<AppEnv>;
  /** 骨架内创建的数据库连接池；未配置数据库时为 null。健康检查与诊断用 */
  pool: Pool | null;
  close: () => Promise<void>;
};

/** appName / version 的格式约束（与网关侧保持一致） */
const APP_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const VERSION_PATTERN = /^(?:latest|\d+)$/;

/**
 * 构建 Hono 应用（不绑定端口）。
 * 供 Vite 插件以中间件方式挂载，或供 CLI 在 serveApp 中独立启动。
 * @param config 应用配置
 * @returns { app, pool, close } —— close 用于释放数据库连接池等资源
 */
export async function buildHonoApp(config: BuildAppConfig): Promise<BuiltApp> {
  const {
    databaseUrl: connectionString,
    cors: corsOptions,
    logger,
    dynamicRouteExecutor,
    onDatabaseError,
    onRequest,
    onResponse,
  } = config;
  const app = new Hono<AppEnv>();

  // 骨架内部日志出口：注入时走宿主出口，未注入回落 console（既有行为）
  const log: SkeletonLogger = logger ?? {
    info: (message) => console.log(message),
    warn: (message) => console.warn(message),
    error: (message) => console.error(message),
  };

  // 请求观测上下文：在所有路由、错误处理和 notFound 之前执行
  app.use("*", async (c, next) => {
    await onRequest?.(c);
    await next();
    await onResponse?.(c, c.res);
    return c.res;
  });

  // 统一处理跨域与预检请求，避免浏览器拦截前端 API 调用
  // exposeHeaders：放行 X-Trace-Id 给页面 JS 读取（浏览器默认只暴露安全名单头，
  // 自定义头对跨域 JS 不可见）——错误提示展示追踪编号依赖此配置
  app.use(
    "*",
    cors({
      origin: corsOptions?.origin ?? "*",
      exposeHeaders: ["X-Trace-Id"],
    }),
  );

  // 初始化数据库连接
  let dbPool: Pool | null = null;
  let db: NodePgDatabase | null = null;

  if (connectionString) {
    dbPool = new Pool({
      connectionString,
      ssl: false,
      max: parsePositiveIntEnv("DATABASE_POOL_MAX", 10),
      connectionTimeoutMillis: parsePositiveIntEnv("PG_CONNECTION_TIMEOUT_MS", 5_000),
      statement_timeout: parsePositiveIntEnv("PG_STATEMENT_TIMEOUT_MS", 30_000),
    });

    // 空闲 client 上的异步错误不会进入请求链路，若不监听会升级为 uncaughtException 杀死进程
    dbPool.on("error", (error) => {
      log.error(`Database pool error: ${error instanceof Error ? error.message : String(error)}`);
      onDatabaseError?.(error);
    });

    db = drizzle(dbPool);

    // 启动探测失败不阻塞服务启动：纯路由业务不依赖数据库，健康度由连接池重连机制兜底
    try {
      await db.execute(sql`SELECT 1`);
      log.info("Database connection established");
    } catch (error) {
      log.warn(
        `Database probe failed at startup: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // 添加数据库中间件
  app.use("*", async (c, next) => {
    if (db) {
      c.set("db", db);
    }
    await next();
  });

  app.onError((err, c) => {
    // 只输出 message：错误细节（堆栈）由执行层的请求 trace 保管，这里不重复
    log.error(`[API ERROR] ${err instanceof Error ? err.message : String(err)}`);
    const code = isServerError(err) ? err.code : 500;
    return c.json(
      {
        success: false,
        message: err instanceof Error ? err.message : String(err),
        code,
      }
      // ServerError 默认 httpStatus 也是 400，但这里保持 500 让前端统一走 error 回调
      // 前端可以通过 code 区分具体业务错误
    );
  });

  app.notFound((c) =>
    c.json({ success: false, message: "Not found", code: 404 })
  );

  app.all("/api/*", async (c) => {
    const reqPath = c.req.path;
    const appName = reqPath.split("/")[2];
    const version = reqPath.split("/")[3];
    const requestPath = c.req.path.replace(`/api/${appName}/${version}`, "") || "/";

    // 租户与版本格式校验：与网关侧同规则。CLI dev 与 Vite 插件路径由此获得与线上一致的行为
    if (!APP_NAME_PATTERN.test(appName ?? "") || !VERSION_PATTERN.test(version ?? "")) {
      throw new ServerError("invalid appName or version", 400);
    }

    const result = await dynamicRouteExecutor(c, requestPath, {
      appName,
      version,
      checkRouteModule: (routeModule) => {
        const method = c.req.method.toUpperCase();
        // 检查 HTTP 方法约束
        // 路由文件可以导出 method 字段来限制允许的请求方法
        // 例如：export const method = 'GET' 或 export const method = ['GET', 'POST']
        const allowedMethods: string | string[] | undefined =
          routeModule.method;
        if (allowedMethods) {
          const methods = Array.isArray(allowedMethods)
            ? allowedMethods.map((m: string) => m.toUpperCase())
            : [allowedMethods.toUpperCase()];
          if (!methods.includes(method)) {
            throw new ServerError("Method Not Allowed", 405);
          }
        }
      },
    });
    return toResponse(c, result);
  });

  const close = async () => {
    if (dbPool) {
      await dbPool.end();
      log.info("Database connection closed");
    }
  };

  return { app, pool: dbPool, close };
}
