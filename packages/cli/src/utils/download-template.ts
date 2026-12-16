import path from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { execa } from "execa";
import fs from "fs-extra";

/**
 * 将 repo 字符串解析为 git clone 可用的 URL 与分支。
 *
 * 支持格式：
 *  - https://任何git主机/...  → 完整 URL（GitLab / GitHub / Gitee 等）
 *  - owner/repo#branch          → 构造为 https://github.com/owner/repo.git（仅 GitHub）
 *
 * #branch 可选，不传时 git clone 使用仓库默认分支。
 */
function parseRepo(repo: string): { url: string; branch?: string } {
  const [repoPart, branch] = repo.split("#");
  let url: string;

  if (repoPart.startsWith("http://") || repoPart.startsWith("https://")) {
    url = repoPart.replace(/\.git$/, "") + ".git";
  } else if (repoPart.includes("/")) {
    url = `https://github.com/${repoPart}.git`;
  } else {
    throw new Error(`无法解析仓库地址: ${repo}`);
  }

  return { url, branch: branch || undefined };
}

/**
 * 用 git clone（--depth 1）拉取仓库到目标目录，完成后删除 .git。
 * 先克隆到临时目录再移入 targetDir，避免目录已存在时的冲突。
 */
async function gitClone(
  url: string,
  branch: string | undefined,
  targetDir: string,
): Promise<void> {
  const tmpDir = path.join(tmpdir(), `lightfish-template-${randomUUID()}`);
  await fs.ensureDir(tmpDir);

  const args = ["clone", "--depth", "1"];
  if (branch) {
    args.push("--branch", branch);
  }
  args.push(url, tmpDir);

  try {
    await execa("git", args, { stdio: "inherit" });
  } catch (error) {
    await fs.remove(tmpDir).catch(() => {});
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Git 克隆失败（${url}）：${detail}`);
  }

  const entries = await fs.readdir(tmpDir);
  for (const entry of entries) {
    if (entry === ".git") continue;
    const src = path.join(tmpDir, entry);
    const dest = path.join(targetDir, entry);
    await fs.move(src, dest, { overwrite: true });
  }

  await fs.remove(tmpDir).catch(() => {});
}

/**
 * 通过 git clone（--depth 1）从远程仓库拉取模板到目标目录。
 * repo 支持完整 HTTPS URL 或 GitHub 短格式 owner/repo#branch。
 * 拉取完成后自动删除 .git 目录。
 */
export async function downloadTemplate(repo: string, targetDir: string) {
  await fs.ensureDir(targetDir);

  const { url, branch } = parseRepo(repo);
  console.log(`正在拉取模板: ${url}${branch ? ` (分支: ${branch})` : ""}`);
  await gitClone(url, branch, targetDir);
  console.log("模板拉取完成");

  const gitDir = path.join(targetDir, ".git");
  if (await fs.pathExists(gitDir)) {
    await fs.remove(gitDir);
    console.log("已删除 .git 目录");
  }
}
