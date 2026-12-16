import path from "node:path";
import fs from "fs-extra";
import prompts from "prompts";

// 清理用户输入的项目名，先只做空白裁剪，保留用户原始命名意图。
export function normalizeProjectName(name: string): string {
  return name.trim();
}

// 把项目名解析成绝对目录，后续所有文件操作都基于这个路径。
export function resolveTargetDir(cwd: string, projectName: string): string {
  return path.resolve(cwd, projectName);
}

/**
 * 检查目标目录是否已存在且非空。
 * 若存在且非空，交互询问是否覆盖（删除后重建）；--yes 模式下直接覆盖。
 * 返回 true 表示可以继续创建，false 表示用户取消。
 */
export async function assertCanCreateProject(targetDir: string, yes?: boolean): Promise<boolean> {
  if (!(await fs.pathExists(targetDir))) {
    return true;
  }

  const files = await fs.readdir(targetDir);
  if (files.length === 0) {
    return true;
  }

  if (yes) {
    await fs.remove(targetDir);
    await fs.ensureDir(targetDir);
    return true;
  }

  const { overwrite } = await prompts(
    {
      type: "confirm",
      name: "overwrite",
      message: `目标目录已存在且不为空：${targetDir}，是否覆盖？`,
      initial: false,
    },
    {
      onCancel() {
        throw new Error("已取消创建项目");
      },
    },
  );

  if (!overwrite) {
    return false;
  }

  await fs.remove(targetDir);
  await fs.ensureDir(targetDir);
  return true;
}

// 把目录名转换成 package.json 可接受的包名格式。
export function toPackageName(projectName: string): string {
  return projectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
