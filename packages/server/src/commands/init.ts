import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cwd } from "node:process";
import { execSync } from "node:child_process";
import prompts from "prompts";
import {
  BUILTIN_DATABASE_SCHEMA_DIR,
  BUILTIN_DATABASE_MIGRATIONS_DIR,
} from "./shared/config";
import {
  INIT_HELLO_ROUTE,
  INIT_SCHEMA_USERS,
  INIT_XYBOT_SERVER_CONFIG,
} from "./init/templates";
import { SERVER_CONFIG_NAME } from "../common/constant";

const PROMPT_OPTS = {
  onCancel: () => {
    console.log("\nCancelled.");
    process.exit(130);
  },
};

/** 用于生成写入 JS 单引号字符串内的用户输入 */
function escapeJsSingleQuoted(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function renderTemplate(
  content: string,
  vars: Record<string, string | number>
): string {
  return content.replaceAll(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const v = vars[key];
    if (v === undefined) throw new Error(`Missing template variable: ${key}`);
    return String(v);
  });
}

/**
 * 获取 skills 目录的路径
 * 发布后：dist/skills/（相对于 __dirname）
 * 开发时：src/skills/（相对于项目根目录）
 */
function getSkillsDirPath(): string | null {
  const searchPaths: string[] = [];

  // 发布后：dist/commands/ 的上级是 dist/，再进 skills/
  searchPaths.push(join(__dirname, "skills"));
  // 开发时：src/commands/ 的上级是 src/，再进 skills/
  searchPaths.push(join(__dirname, "..", "src", "skills"));

  for (const p of searchPaths) {
    if (existsSync(p)) {
      return p;
    }
  }
  return null;
}

/** IDE 环境到 skill 目标目录的映射 */
const IDE_SKILL_DIRS: Record<string, string> = {
  cursor: ".cursor/skills",
  "vscode-cline": ".cline/skills",
  windsurf: ".windsurf/skills",
};

/** 检测项目使用的包管理器 */
function detectPackageManager(projectRoot: string): "pnpm" | "yarn" | "npm" {
  if (existsSync(join(projectRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(projectRoot, "yarn.lock"))) return "yarn";
  return "npm";
}

/** 安装 drizzle-orm 和 pg 依赖 */
function installDependencies(projectRoot: string) {
  console.log("Installing dependencies (drizzle-orm, pg)...");
  const pm = detectPackageManager(projectRoot);
  const installCmd =
    pm === "pnpm"
      ? `pnpm add drizzle-kit drizzle-orm pg -D`
      : pm === "yarn"
        ? `yarn add drizzle-kit drizzle-orm pg -D`
        : `npm install drizzle-kit drizzle-orm pg -D`;
  execSync(installCmd, { stdio: "inherit", cwd: projectRoot });
  console.log("Dependencies installed successfully.");
}

/** 当前项目 package.json 的 name，供 schema 前缀默认值；缺失或解析失败时为 myapp */
function readProjectPackageName(projectRoot: string): string {
  const pkgPath = join(projectRoot, "package.json");
  if (!existsSync(pkgPath)) return "myapp";
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: unknown };
    if (typeof pkg.name !== "string") return "myapp";
    const name = pkg.name.trim();
    return name.length > 0 ? name : "myapp";
  } catch {
    return "myapp";
  }
}

/**
 * 初始化 server 项目
 * 创建配置文件、路由目录和示例路由文件
 */
export async function init() {
  console.log("初始化 Server 配置...");
  const projectRoot = cwd();
  const configPath = join(projectRoot, SERVER_CONFIG_NAME);
  const defaultAppName = readProjectPackageName(projectRoot);

  try {
    let shouldCreateConfig = !existsSync(configPath);
    if (existsSync(configPath)) {
      const res = await prompts(
        {
          type: "confirm",
          name: "overwrite",
          message: "Configuration file already exists. Overwrite?",
          initial: false,
        },
        PROMPT_OPTS
      );
      shouldCreateConfig = Boolean(res.overwrite);
    }

    const answers = await prompts(
      [
        {
          type: "text",
          name: "appName",
          message: "Application name (database schema prefix)",
          initial: defaultAppName,
        },
        {
          type: "text",
          name: "apiDir",
          message: "API directory",
          initial: "./server/router",
        },
      ],
      PROMPT_OPTS
    );

    // IDE 环境选择（用于生成 AI 辅助编码的 skill 规则文件）
    const ideAnswer = await prompts(
      {
        type: "select",
        name: "ide",
        message: "Select your IDE/editor for AI skill rules",
        choices: [
          { title: "Cursor", value: "cursor", description: ".cursor/skills/" },
          {
            title: "VS Code (Cline)",
            value: "vscode-cline",
            description: ".cline/skills/",
          },
          {
            title: "Windsurf",
            value: "windsurf",
            description: ".windsurf/skills/",
          },
          {
            title: "None (skip)",
            value: "none",
            description: "Skip skill file generation",
          },
        ],
        initial: 0,
      },
      PROMPT_OPTS
    );

    const appName = answers.appName as string;
    const apiDir = answers.apiDir as string;
    const selectedIde = ideAnswer.ide as string;

    const tplVars: Record<string, string | number> = {
      apiDir: escapeJsSingleQuoted(apiDir),
      appName: escapeJsSingleQuoted(appName),
    };

    if (shouldCreateConfig) {
      writeFileSync(
        configPath,
        renderTemplate(INIT_XYBOT_SERVER_CONFIG, tplVars)
      );
      console.log("Created config.json");
    }

    const routerDir = join(projectRoot, apiDir);
    if (!existsSync(routerDir)) {
      mkdirSync(routerDir, { recursive: true });
      console.log(`Created ${apiDir} directory`);
    }

    const exampleRouteDir = join(routerDir, "hello");
    const exampleRoutePath = join(exampleRouteDir, "index.ts");
    if (!existsSync(exampleRoutePath)) {
      mkdirSync(exampleRouteDir, { recursive: true });
      writeFileSync(exampleRoutePath, renderTemplate(INIT_HELLO_ROUTE, {}));
      console.log(`Created example route: ${apiDir}/hello/index.ts`);
    }

    const schemaDirFull = join(projectRoot, BUILTIN_DATABASE_SCHEMA_DIR);
    if (!existsSync(schemaDirFull)) {
      mkdirSync(schemaDirFull, { recursive: true });
      console.log(`Created ${BUILTIN_DATABASE_SCHEMA_DIR} directory`);
    }

    const schemaIndexPath = join(schemaDirFull, "index.ts");
    if (!existsSync(schemaIndexPath)) {
      writeFileSync(
        schemaIndexPath,
        renderTemplate(INIT_SCHEMA_USERS, tplVars)
      );
      console.log(
        `Created schema index: ${BUILTIN_DATABASE_SCHEMA_DIR}/index.ts`
      );
    }

    const migrationsDirFull = join(
      projectRoot,
      BUILTIN_DATABASE_MIGRATIONS_DIR
    );
    if (!existsSync(migrationsDirFull)) {
      mkdirSync(migrationsDirFull, { recursive: true });
      console.log(`Created ${BUILTIN_DATABASE_MIGRATIONS_DIR} directory`);
    }

    // 复制 skills 目录到 IDE 对应目录
    if (selectedIde !== "none") {
      const skillsSourceDir = getSkillsDirPath();
      if (skillsSourceDir) {
        const skillDirName = IDE_SKILL_DIRS[selectedIde];
        if (skillDirName) {
          const targetDir = join(projectRoot, skillDirName);
          mkdirSync(targetDir, { recursive: true });
          // 使用 cp -R 递归复制整个 skills 目录内容
          execSync(`cp -R "${skillsSourceDir}/." "${targetDir}"`);
          console.log(`Created AI skill rules: ${skillDirName}/`);
        }
      } else {
        console.warn(
          "[warn] Skills directory not found, skipping AI skill rules generation"
        );
      }
    }

    if (existsSync(configPath) && !shouldCreateConfig) {
      console.log(
        `Note: You can update your ${SERVER_CONFIG_NAME} with the following structure:`
      );
      console.log(`\n${renderTemplate(INIT_XYBOT_SERVER_CONFIG, tplVars)}`);
    }

    // 安装 drizzle-orm 和 pg 依赖
    installDependencies(projectRoot);

    console.log("Initialization complete!");
  } catch (error) {
    console.error("Initialization failed:", error);
    throw error;
  }
}
