import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE_ROOT,
  getRequiredEnvNames,
  loadDotenv,
  resolvePublishEnv,
  type PublishEnv,
} from "../utils/env";
import { detectBuild, runBuildSteps, type BuildDetection } from "../utils/build";
import { uploadDist, walkDir, withPrefix } from "../utils/oss";
import { notifyDeploy, type NotifyPayload } from "../utils/notify";

export interface PublishOptions {
  cwd?: string;
  app?: string;
  version?: string;
  dist?: string;
  note?: string;
  envPath?: string;
  skipBuild?: boolean;
  noNotify?: boolean;
  dryRun?: boolean;
}

interface ResolvedPublish {
  cwd: string;
  appName: string;
  version: string;
  distDir: string;
  baseRoot: string;
  root: string;
  viteBaseUrl: string;
  objectPrefix: string;
  ossIndexUrl: string;
  notify: boolean;
  skipBuild: boolean;
  note?: string;
}

/** 生成 UTC 时间戳版本号 YYYYMMDDHHmmss(纯数字,兼容部署 API 的 number 契约)。 */
export function generateVersion(date: Date = new Date()): string {
  return date.toISOString().replace(/[-T:.Z]/g, "").slice(0, 14);
}

interface PackageJsonLike {
  name?: string;
}

function readPackageJsonName(cwd: string): string | undefined {
  const file = path.join(cwd, "package.json");
  if (!fs.existsSync(file)) return undefined;
  const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as PackageJsonLike;
  return pkg.name;
}

/**
 * 解析 APP_NAME,优先级:--app > package.json#name(去 @scope/) > 报错。
 */
export function resolveAppName(options: { cwd: string; app?: string }): string {
  if (options.app) return options.app;
  const pkgName = readPackageJsonName(options.cwd);
  if (pkgName) {
    return pkgName.startsWith("@") ? pkgName.replace(/^@[^/]+\//, "") : pkgName;
  }
  throw new Error("无法确定 APP_NAME:请通过 --app 指定,或确保 package.json 含 name 字段");
}

/** 校验 version 为纯数字(与部署 API 的 number 契约一致)。 */
function assertNumericVersion(version: string): void {
  if (!/^\d+$/.test(version)) {
    throw new Error(`version 必须为纯数字(与部署 API 的 number 契约一致),收到:${version}`);
  }
}

function resolveOptions(options: PublishOptions): ResolvedPublish {
  const cwd = options.cwd ?? process.cwd();
  const appName = resolveAppName({ cwd, app: options.app });
  const version = options.version ?? generateVersion();
  assertNumericVersion(version);

  const distDir = path.resolve(cwd, options.dist ?? "dist");
  const notify = !options.noNotify;
  const baseRoot = process.env.BASE_ROOT || DEFAULT_BASE_ROOT;
  const root = baseRoot.replace(/\/+$/, "");
  const viteBaseUrl = root ? `${root}/${appName}/${version}/` : `/${appName}/${version}/`;
  const objectPrefix = `${appName}/${version}`;
  const ossIndexUrl = `${root}/${appName}/${version}/index.html`;

  return {
    cwd,
    appName,
    version,
    distDir,
    baseRoot,
    root,
    viteBaseUrl,
    objectPrefix,
    ossIndexUrl,
    notify,
    skipBuild: options.skipBuild ?? false,
    note: options.note,
  };
}

function printBuildPlanDryRun(detection: BuildDetection): void {
  if (!detection.vite && !detection.server) {
    console.log("[publish] (dry-run) 未检测到 Vite 或 lightfish-server,构建将失败");
    return;
  }
  console.log("[publish] (dry-run) 将执行构建:");
  if (detection.vite) console.log("[publish] (dry-run)   vite build");
  if (detection.server) {
    console.log("[publish] (dry-run)   lightfish-server build");
    console.log("[publish] (dry-run)   lightfish-server db push");
  }
}

function printEnvDryRun(serverDetected: boolean, notify: boolean): void {
  const required = getRequiredEnvNames({ notify, serverDetected });
  console.log("[publish] (dry-run) 环境变量预检:");
  for (const name of required) {
    const present = process.env[name] !== undefined && process.env[name] !== "";
    console.log(`[publish] (dry-run)   ${present ? "✓" : "✗"} ${name}`);
  }
}

function printUploadPlanDryRun(options: ResolvedPublish): void {
  const files = walkDir(options.distDir);
  if (files.length === 0) {
    console.log(`[publish] (dry-run) 产物目录 ${options.distDir} 为空或不存在(构建后将生成)`);
    return;
  }
  console.log(`[publish] (dry-run) 将上传 ${files.length} 个文件到 OSS 前缀:${options.objectPrefix}/`);
  for (const { key } of files) {
    console.log(`[publish] (dry-run)   ${withPrefix(options.objectPrefix, key)}`);
  }
}

export interface NotifyPayloadParams {
  appName: string;
  version: string;
  ossIndexUrl: string;
  note?: string;
}

/** 构造通知 body:domain 由 appName 派生为 <app>.lightfish.top,note 非空时纳入。 */
export function buildNotifyPayload(params: NotifyPayloadParams): NotifyPayload {
  const payload: NotifyPayload = {
    id: params.appName,
    version: Number(params.version),
    ossIndexUrl: params.ossIndexUrl,
    domain: `${params.appName}.lightfish.top`,
  };
  if (params.note) payload.note = params.note;
  return payload;
}

function printNotifyPlanDryRun(options: ResolvedPublish, pubEnv: PublishEnv): void {
  if (!options.notify) {
    console.log("[publish] (dry-run) 通知已跳过(--no-notify)");
    return;
  }
  const payload = buildNotifyPayload({
    appName: options.appName,
    version: options.version,
    ossIndexUrl: options.ossIndexUrl,
    note: options.note,
  });
  console.log("[publish] (dry-run) 将 POST 通知:");
  console.log(`[publish] (dry-run)   url: ${pubEnv.deployApiUrl ?? "(未配置 DEPLOY_API_URL)"}`);
  console.log(`[publish] (dry-run)   body: ${JSON.stringify(payload)}`);
}

/**
 * publish 主流程:加载 env → 解析配置 → 构建 → 上传 OSS → 通知部署 API。
 * dry-run 模式只打印将做什么,不执行任何副作用。
 */
export async function runPublish(options: PublishOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  loadDotenv({ cwd, envPath: options.envPath });

  const resolved = resolveOptions(options);
  console.log(`[publish] app=${resolved.appName} version=${resolved.version} dist=${resolved.distDir}`);

  let serverDetected = false;
  if (!resolved.skipBuild) {
    const detection = detectBuild(resolved.cwd);
    serverDetected = detection.server;

    if (options.dryRun) {
      printBuildPlanDryRun(detection);
    }
  }

  // 严格解析提前到构建之前:缺环境变量在跑构建前就失败,不白跑
  const pubEnv = options.dryRun
    ? softResolveEnv(resolved.notify, serverDetected)
    : resolvePublishEnv({ notify: resolved.notify, serverDetected });

  if (options.dryRun) {
    printEnvDryRun(serverDetected, resolved.notify);
    printUploadPlanDryRun(resolved);
    printNotifyPlanDryRun(resolved, pubEnv);
    console.log("[publish] (dry-run) 完成,未执行任何副作用");
    return;
  }

  if (!resolved.skipBuild) {
    console.log("[publish] 开始构建...");
    const buildEnv: Record<string, string | undefined> = {
      VITE_BASE_URL: resolved.viteBaseUrl,
      BASE_ROOT: resolved.baseRoot,
      APP_NAME: resolved.appName,
      BUILD_VERSION: resolved.version,
      // 迁移目标 = 线上库(本地开发的 DATABASE_URL 是开发库,与发布无关)
      DATABASE_URL: pubEnv.deployDatabaseUrl,
    };
    await runBuildSteps({
      cwd: resolved.cwd,
      env: buildEnv,
    });
    console.log("[publish] 构建完成");
  }

  if (!fs.existsSync(resolved.distDir)) {
    throw new Error(`产物目录不存在:${resolved.distDir}`);
  }
  console.log("[publish] 开始上传 OSS...");
  const { fail } = await uploadDist({
    region: pubEnv.ossRegion,
    bucket: pubEnv.ossBucket,
    accessKeyId: pubEnv.ossAccessKeyId,
    accessKeySecret: pubEnv.ossAccessKeySecret,
    objectPrefix: resolved.objectPrefix,
    distDir: resolved.distDir,
  });
  if (fail > 0) {
    throw new Error(`OSS 上传有 ${fail} 个文件失败`);
  }
  console.log("[publish] OSS 上传完成");

  if (resolved.notify) {
    console.log("[publish] 开始通知部署 API...");
    const payload = buildNotifyPayload({
      appName: resolved.appName,
      version: resolved.version,
      ossIndexUrl: resolved.ossIndexUrl,
      note: resolved.note,
    });
    await notifyDeploy({ apiUrl: pubEnv.deployApiUrl!, payload, adminToken: pubEnv.adminToken });
    console.log("[publish] 通知完成");
  }
}

/** dry-run 用:不抛错地解析 env,缺失项留空,仅用于展示。 */
function softResolveEnv(notify: boolean, serverDetected: boolean): PublishEnv {
  return {
    ossRegion: process.env.OSS_REGION ?? "",
    ossBucket: process.env.OSS_BUCKET ?? "",
    ossAccessKeyId: process.env.OSS_ACCESS_KEYID ?? "",
    ossAccessKeySecret: process.env.OSS_ACCESS_KEYSECRET ?? process.env.OSS_ACCESS_KEYSECRECT ?? "",
    adminToken: process.env.ADMIN_TOKEN ?? "",
    deployApiUrl: notify ? process.env.DEPLOY_API_URL : undefined,
    deployDatabaseUrl: process.env.DEPLOY_DATABASE_URL,
    baseRoot: process.env.BASE_ROOT || DEFAULT_BASE_ROOT,
  };
}
