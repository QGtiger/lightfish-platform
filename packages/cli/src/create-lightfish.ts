#!/usr/bin/env node
import cac from "cac";
import { createProject } from "./commands/create";
import { readPackageVersion } from "./utils/package-info";
import { isPackageManager, type PackageManager } from "./utils/package-manager";

const cli = cac("create-lightfish");

interface CliOptions {
  pm?: string;
  template?: string;
  remote?: boolean;
  skipInstall?: boolean;
  git?: boolean;
  yes?: boolean;
}

cli
  .command("[projectName]", "创建 Lightfish React Vite 项目")
  .option("--pm <pm>", "包管理器：npm、yarn、pnpm、bun", { default: "pnpm" })
  .option("--template <id>", "内置模板 id，例如 react-vite")
  .option("--remote", "强制走 git 拉取内置模板（忽略本地副本）")
  .option("--skip-install", "跳过依赖安装")
  .option("--git", "创建后初始化 git")
  .option("-y, --yes", "使用默认选项并跳过确认")
  // create-lightfish 只负责创建项目，根命令直接进入 createProject。
  .action(async (projectName: string | undefined, options: CliOptions) => {
    try {
      const packageManager = options.pm ?? "pnpm";
      if (!isPackageManager(packageManager)) {
        throw new Error(`不支持的包管理器：${packageManager}`);
      }

      await createProject({
        projectName,
        packageManager: packageManager as PackageManager,
        template: options.template,
        remote: options.remote,
        skipInstall: options.skipInstall,
        git: options.git,
        yes: options.yes,
      });
      process.exit(0);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`创建失败：${message}`);
      process.exit(1);
    }
  });

cli.help();
cli.version(readPackageVersion());
cli.parse();
