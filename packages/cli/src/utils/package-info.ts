import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface PackageJson {
  version?: string;
}

const dirname = path.dirname(fileURLToPath(import.meta.url));

// 从包根目录的 package.json 读取版本，避免 CLI 入口里硬编码版本号。
export function readPackageVersion(): string {
  const packageJsonPathCandidates = [
    // 源码模式：src/utils/package-info.ts -> packages/cli/package.json
    path.resolve(dirname, "../../package.json"),
    // 构建产物模式：dist/lightfish.js -> packages/cli/package.json
    path.resolve(dirname, "../package.json"),
  ];
  const packageJsonPath = packageJsonPathCandidates.find((candidate) => fs.existsSync(candidate));
  if (!packageJsonPath) {
    return "0.0.0";
  }

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as PackageJson;

  return packageJson.version ?? "0.0.0";
}
