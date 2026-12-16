import path from "node:path";
import { execa } from "execa";
import fs from "fs-extra";
import prompts from "prompts";
import { copyLocalTemplate } from "../utils/copy-template";
import { downloadTemplate } from "../utils/download-template";
import {
  installCommand,
  isPackageManager,
  type PackageManager,
} from "../utils/package-manager";
import {
  assertCanCreateProject,
  normalizeProjectName,
  resolveTargetDir,
  toPackageName,
} from "../utils/project";
import { replaceToken } from "../utils/replace-token";
import { resolveTemplate, type ResolvedTemplate } from "../utils/resolve-template";

export interface CreateCommandOptions {
  cwd?: string;
  projectName?: string;
  packageManager?: PackageManager;
  /** 内置 registry 中的模板 id，如 react-vite */
  template?: string;
  /** 强制走 git 拉取内置模板，忽略本地副本。 */
  remote?: boolean;
  install?: boolean;
  skipInstall?: boolean;
  git?: boolean;
  yes?: boolean;
}

/** 合并命令行、交互与默认值后的创建配置，供主流程各步骤共用。 */
interface ResolvedCreateOptions {
  cwd: string;
  projectName: string;
  targetDir: string;
  packageManager: PackageManager;
  template: ResolvedTemplate;
  install: boolean;
  git: boolean;
}

// 模板仓库里的 package.json 名由用户项目名覆盖，CLI 不改动模板内其它文件。
async function patchPackageJsonName(targetDir: string, projectName: string) {
  const packageJsonPath = path.join(targetDir, "package.json");
  if (!(await fs.pathExists(packageJsonPath))) {
    throw new Error("模板缺少 package.json");
  }

  const packageJson = (await fs.readJson(packageJsonPath)) as { name?: string };
  packageJson.name = toPackageName(projectName);
  await fs.writeJson(packageJsonPath, packageJson, { spaces: 2 });
}

// 合并命令行参数、交互式回答和默认值，产出后续创建流程唯一使用的配置对象。
async function resolveCreateOptions(options: CreateCommandOptions): Promise<ResolvedCreateOptions> {
  const cwd = options.cwd ?? process.cwd();
  // --yes 且未传项目名时，使用默认名 "lightfish-app"，跳过交互
  const initialProjectName = options.projectName
    ? normalizeProjectName(options.projectName)
    : options.yes
      ? "lightfish-app"
      : "";
  const answers = await prompts(
    [
      {
        type: initialProjectName ? null : "text",
        name: "projectName",
        message: "项目名",
        initial: "lightfish-app",
      },
      {
        type: options.install !== undefined || options.skipInstall || options.yes ? null : "confirm",
        name: "install",
        message: "是否立即安装依赖？",
        initial: false,
      },
      {
        type: options.git !== undefined || options.yes ? null : "confirm",
        name: "git",
        message: "是否初始化 git？",
        initial: false,
      },
    ],
    {
      onCancel() {
        throw new Error("已取消创建项目");
      },
    },
  );

  const projectName = normalizeProjectName(initialProjectName || answers.projectName);
  if (!projectName) {
    throw new Error("项目名不能为空");
  }

  const packageManager = options.packageManager ?? "pnpm";
  if (!isPackageManager(packageManager)) {
    throw new Error(`不支持的包管理器：${String(packageManager)}`);
  }

  const template = await resolveTemplate({
    template: options.template,
    remote: options.remote,
    yes: options.yes,
  });

  // --yes 模式下：默认安装依赖、初始化 git、使用 pnpm
  // 用户可通过 --skip-install / --no-git 等显式覆盖
  const yesMode = options.yes === true;
  return {
    cwd,
    projectName,
    targetDir: resolveTargetDir(cwd, projectName),
    packageManager,
    template,
    install: options.skipInstall ? false : (options.install ?? (yesMode ? true : (answers.install ?? false))),
    git: options.git ?? (yesMode ? true : (answers.git ?? false)),
  };
}

// 用户显式选择安装时，按所选包管理器执行依赖安装。
async function maybeInstall(options: ResolvedCreateOptions) {
  if (!options.install) {
    return;
  }

  const [command, args] = installCommand(options.packageManager);
  await execa(command, args, {
    cwd: options.targetDir,
    stdio: "inherit",
  });
}

// 用户显式选择初始化 git 时，在生成项目目录里执行 git init（与模板拉取无关，始终是全新仓库）。
async function maybeInitGit(options: ResolvedCreateOptions) {
  if (!options.git) {
    return;
  }

  await execa("git", ["init"], {
    cwd: options.targetDir,
    stdio: "inherit",
  });
}

// 按解析出的模板来源写入目标目录：本地副本优先（秒级），否则 git clone。
async function writeTemplate(template: ResolvedTemplate, targetDir: string) {
  if (template.type === "local") {
    console.log(`[create] 使用内置模板：${template.id}`);
    await copyLocalTemplate(template.dir, targetDir);
    console.log("[create] 内置模板拷贝完成");
    return;
  }

  console.log(`[create] 使用 git 模板：${template.id}`);
  await downloadTemplate(template.repo, targetDir);
}

/**
 * create 命令主流程：解析选项 → 写入模板 → 改包名 → 可选 install / git init。
 * 模板默认走内置本地副本；--remote 或副本缺失时回退 git clone。
 */
export async function createProject(options: CreateCommandOptions = {}) {
  const resolvedOptions = await resolveCreateOptions(options);
  const canCreate = await assertCanCreateProject(resolvedOptions.targetDir, options.yes);
  if (!canCreate) {
    throw new Error("已取消创建项目");
  }

  console.log("[create] 开始写入模板...");
  await writeTemplate(resolvedOptions.template, resolvedOptions.targetDir);
  console.log("[create] 模板写入完成");

  console.log("[create] 开始修改 package.json...");
  await patchPackageJsonName(resolvedOptions.targetDir, resolvedOptions.projectName);
  console.log("[create] package.json 修改完成");

  console.log("[create] 开始替换项目名占位符...");
  await replaceToken(resolvedOptions.targetDir, "__PROJECT_NAME__", resolvedOptions.projectName);
  console.log("[create] 占位符替换完成");

  console.log("[create] 开始安装依赖...");
  await maybeInstall(resolvedOptions);
  console.log("[create] 依赖安装完成");

  console.log("[create] 开始初始化 git...");
  await maybeInitGit(resolvedOptions);
  console.log("[create] git 初始化完成");

  return resolvedOptions;
}
