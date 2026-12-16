import fs from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

/** 部署相关环境变量解析结果。 */
export interface PublishEnv {
  ossRegion: string;
  ossBucket: string;
  ossAccessKeyId: string;
  ossAccessKeySecret: string;
  /** 登记发布接口的管理令牌,仅在通知开启时必需 */
  adminToken: string;
  /** 仅在通知开启时必需 */
  deployApiUrl?: string;
  /** 发布迁移的目标库(线上库),server 项目必需;本地开发的 DATABASE_URL 与它无关 */
  deployDatabaseUrl?: string;
  /** 有默认值,可被 env 覆盖 */
  baseRoot: string;
}

export interface LoadEnvOptions {
  cwd: string;
  /** 显式 --env 路径;不传则加载 cwd/.env + cwd/.env.local */
  envPath?: string;
}

export interface ResolveEnvOptions {
  notify: boolean;
  serverDetected: boolean;
}

/** 与 CI 工作流一致的 OSS 根地址默认值。 */
export const DEFAULT_BASE_ROOT = "https://lf-frontend.oss-cn-beijing.aliyuncs.com";

/**
 * 加载 .env 文件并回填 process.env,优先级:process.env > .env.local > .env。
 * 仅回填 process.env 中尚未存在的键,避免覆盖调用方已设定的环境变量。
 * 传入 envPath 时只加载该文件,不再附加 .env.local。
 */
export function loadDotenv({ cwd, envPath }: LoadEnvOptions): void {
  let merged: Record<string, string>;
  if (envPath) {
    merged = readEnvFile(path.resolve(cwd, envPath));
  } else {
    const base = readEnvFile(path.resolve(cwd, ".env"));
    const local = readEnvFile(path.resolve(cwd, ".env.local"));
    merged = { ...base, ...local };
  }

  for (const [key, value] of Object.entries(merged)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function readEnvFile(file: string): Record<string, string> {
  if (!fs.existsSync(file)) return {};
  return parse(fs.readFileSync(file, "utf8"));
}

/** 返回当前场景下必需的环境变量名,供严格校验与 dry-run 预检共用。 */
export function getRequiredEnvNames({ notify, serverDetected }: ResolveEnvOptions): string[] {
  const required = ["OSS_REGION", "OSS_BUCKET", "OSS_ACCESS_KEYID", "OSS_ACCESS_KEYSECRET"];
  if (notify) required.push("DEPLOY_API_URL", "ADMIN_TOKEN");
  // 发布迁移的目标库(线上库)。本地开发的 DATABASE_URL 与发布无关,不在此列
  if (serverDetected) required.push("DEPLOY_DATABASE_URL");
  return required;
}

/**
 * 从给定 env(默认 process.env)解析并校验部署所需环境变量。
 * 缺必需项时抛出明确错误,指明该配置哪个变量。
 */
export function resolvePublishEnv(
  options: ResolveEnvOptions,
  env: Record<string, string | undefined> = process.env,
): PublishEnv {
  const required = getRequiredEnvNames(options);
  // Secret 兼容别名:正确拼法 OSS_ACCESS_KEYSECRET 优先,旧拼法 OSS_ACCESS_KEYSECRECT(沿用旧 CI secrets)二者其一即视为已提供
  const provided = (name: string) =>
    Boolean(env[name]) || (name === "OSS_ACCESS_KEYSECRET" && Boolean(env.OSS_ACCESS_KEYSECRECT));
  const missing = required.filter((name) => !provided(name));
  if (missing.length > 0) {
    throw new Error(
      `缺少必需环境变量:${missing.join(", ")}(请在 .env / .env.local 或环境变量中配置)`,
    );
  }

  return {
    ossRegion: env.OSS_REGION!,
    ossBucket: env.OSS_BUCKET!,
    ossAccessKeyId: env.OSS_ACCESS_KEYID!,
    ossAccessKeySecret: (env.OSS_ACCESS_KEYSECRET ?? env.OSS_ACCESS_KEYSECRECT)!,
    adminToken: env.ADMIN_TOKEN!,
    deployApiUrl: options.notify ? env.DEPLOY_API_URL : undefined,
    deployDatabaseUrl: env.DEPLOY_DATABASE_URL,
    baseRoot: env.BASE_ROOT || DEFAULT_BASE_ROOT,
  };
}
