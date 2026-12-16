export type PackageManager = "npm" | "yarn" | "pnpm" | "bun";

// 运行时校验用户传入的 --pm，保证后续 switch 分支类型收窄。
export function isPackageManager(value: unknown): value is PackageManager {
  return value === "npm" || value === "yarn" || value === "pnpm" || value === "bun";
}

// 不同包管理器的安装命令不完全一致，这里统一转换成 execa 可执行格式。
export function installCommand(packageManager: PackageManager): [string, string[]] {
  switch (packageManager) {
    case "npm":
      return ["npm", ["install"]];
    case "yarn":
      return ["yarn", []];
    case "bun":
      return ["bun", ["install"]];
    case "pnpm":
    default:
      return ["pnpm", ["install"]];
  }
}
