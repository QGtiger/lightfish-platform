#!/usr/bin/env node
import cac from "cac";
import { execa } from "execa";
import { createProject } from "./commands/create";
import { runPublish } from "./commands/publish";
import { readPackageVersion } from "./utils/package-info";
import { isPackageManager, type PackageManager } from "./utils/package-manager";

const cli = cac("lightfish");

interface CreateOptions {
  pm?: string;
  template?: string;
  remote?: boolean;
  skipInstall?: boolean;
  git?: boolean;
  yes?: boolean;
}

interface PublishOptions {
  app?: string;
  version?: string;
  dist?: string;
  note?: string;
  env?: string;
  build?: boolean;
  notify?: boolean;
  dryRun?: boolean;
}

// build 命令目前先作为 vite build 的薄封装，后续可在这里加部署配置、产物处理等逻辑。
async function runBuild() {
  // 后续待办：在 vite build 前后接入 Lightfish 自定义构建逻辑。
  await execa("vite", ["build"], {
    cwd: process.cwd(),
    preferLocal: true,
    stdio: "inherit",
  });
}

cli
  .command("create [projectName]", "创建 Lightfish React Vite 项目")
  .option("--pm <pm>", "包管理器：npm、yarn、pnpm、bun", { default: "pnpm" })
  .option("--template <id>", "内置模板 id，例如 react-vite")
  .option("--remote", "强制走 git 拉取内置模板（忽略本地副本）")
  .option("--skip-install", "跳过依赖安装")
  .option("--git", "创建后初始化 git")
  .option("-y, --yes", "使用默认选项并跳过确认")
  // create 子命令与 create-lightfish 共用同一套创建流程，避免两个入口行为分叉。
  .action(async (projectName: string | undefined, options: CreateOptions) => {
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

cli.command("build", "执行 Vite 构建，后续会叠加 Lightfish 构建逻辑").action(async () => {
  try {
    await runBuild();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`构建失败：${message}`);
    process.exitCode = 1;
  }
});

cli
  .command("publish", "构建并部署到 OSS，带管理令牌登记到平台（发布链路详见 README）")
  .option("--app <name>", "覆盖 APP_NAME（默认 package.json#name 去 scope）")
  .option("--version <v>", "覆盖 BUILD_VERSION（默认 UTC 时间戳 YYYYMMDDHHmmss）")
  .option("--dist <dir>", "产物目录", { default: "dist" })
  .option("--note <text>", "通知 body 的 note 字段，不传则省略")
  .option("--env <path>", "指定 .env 文件路径（默认 cwd/.env + .env.local）")
  .option("--no-build", "跳过构建，使用已有 dist")
  .option("--no-notify", "跳过通知部署 API")
  .option("--dry-run", "只打印将做什么，不执行")
  .action(async (options: PublishOptions) => {
    try {
      await runPublish({
        app: options.app,
        version: options.version,
        dist: options.dist,
        note: options.note,
        envPath: options.env,
        skipBuild: options.build === false,
        noNotify: options.notify === false,
        dryRun: options.dryRun,
      });
      process.exit(0);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`发布失败：${message}`);
      process.exit(1);
    }
  });

// 没输入子命令时展示帮助，给未来 build/tools 等命令预留主入口。
cli.command("", "显示帮助").action(() => {
  cli.outputHelp();
});

cli.help();
// 用 -v / --cli-version 显示 CLI 版本,把 --version 让给 publish 子命令的 BUILD_VERSION。
cli.version(readPackageVersion(), "-v, --cli-version");
cli.parse();
