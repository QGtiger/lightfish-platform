import fs from "node:fs";
import path from "node:path";
import { execa, type Options } from "execa";

/** 支持的 lightfish-server 配置文件名(扩展名集合)。 */
const SERVER_CONFIG_FILES = [
  "lightfish-server.config.js",
  "lightfish-server.config.ts",
  "lightfish-server.config.mjs",
  "lightfish-server.config.cjs",
];

const VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mts",
  "vite.config.mjs",
  "vite.config.cjs",
];

export interface BuildDetection {
  vite: boolean;
  server: boolean;
}

interface PackageJsonLike {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** 读取 cwd 下 package.json,缺失返回 undefined。 */
function readPackageJson(cwd: string): PackageJsonLike | undefined {
  const file = path.join(cwd, "package.json");
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8")) as PackageJsonLike;
}

/** 是否为 Vite 项目:存在 vite 配置文件,或 package.json 依赖中含 vite。 */
function hasVite(cwd: string): boolean {
  if (VITE_CONFIG_FILES.some((f) => fs.existsSync(path.join(cwd, f)))) return true;
  const pkg = readPackageJson(cwd);
  if (pkg) {
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    if ("vite" in deps) return true;
  }
  return false;
}

/**
 * 检测项目构建能力。
 * - vite:存在 vite 配置文件或 vite 依赖
 * - server:cwd 下存在 lightfish-server.config.{js,ts,mjs,cjs}
 */
export function detectBuild(cwd: string): BuildDetection {
  return {
    vite: hasVite(cwd),
    server: SERVER_CONFIG_FILES.some((f) => fs.existsSync(path.join(cwd, f))),
  };
}

export interface RunBuildOptions {
  cwd: string;
  /** 注入给构建子进程的环境变量(覆盖同名 process.env)。 */
  env: Record<string, string | undefined>;
}

/**
 * 按检测出的能力组合执行构建命令。
 * - 仅 vite:`vite build`
 * - vite + server:`vite build` → `lightfish-server build` → `lightfish-server db push`
 * 检测到 server 时无条件执行 db push。用 execa preferLocal 走项目本地依赖,stdio 继承输出。
 */
export async function runBuildSteps(options: RunBuildOptions): Promise<void> {
  const detection = detectBuild(options.cwd);
  if (!detection.vite && !detection.server) {
    throw new Error("未检测到 Vite 或 lightfish-server,无法构建");
  }

  const execOptions: Options = {
    cwd: options.cwd,
    preferLocal: true,
    stdio: "inherit",
    env: { ...process.env, ...options.env },
  };

  if (detection.vite) {
    await execa("vite", ["build"], execOptions);
  }
  if (detection.server) {
    await execa("lightfish-server", ["build"], execOptions);
    await execa("lightfish-server", ["db", "push"], execOptions);
  }
}
