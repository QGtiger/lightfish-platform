import path from "node:path";
import fs from "fs-extra";

/** 拷贝时跳过的目录/文件名（防御性：内置副本本就不含这些）。 */
const SKIP_NAMES = new Set([".git", "node_modules", "dist"]);

/**
 * 暂存名 → 真实名 的还原映射。
 * dist/templates 里 .gitignore 等被 copy-templates.mjs 改名为 _gitignore 以绕过 npm pack 剥离，
 * 拷贝到用户项目时还原成 .gitignore。与 copy-templates.mjs 的 STASH_MAP 互为逆映射，两边需同步维护。
 * 源码模式（tsx 直读 packages/cli/templates）下文件本就是 .gitignore，不在映射里，按原名拷贝即可。
 */
const RESTORE_MAP: Record<string, string> = {
  _gitignore: ".gitignore",
  _gitattributes: ".gitattributes",
  _npmignore: ".npmignore",
  _gitkeep: ".gitkeep",
};

/**
 * 递归拷贝模板目录到目标目录（含隐藏文件）。
 * 跳过源端的 .git / node_modules / dist，避免误拷开发产物。
 * _gitignore 等暂存名还原为 .gitignore。
 * 目标目录由调用方（assertCanCreateProject）保证已清空/创建。
 */
export async function copyLocalTemplate(srcDir: string, targetDir: string): Promise<void> {
  await fs.ensureDir(targetDir);

  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_NAMES.has(entry.name)) continue;

    const src = path.join(srcDir, entry.name);
    // 还原暂存名：_gitignore -> .gitignore（dist 模式）；源码模式原名即 .gitignore，不命中映射。
    const destName = RESTORE_MAP[entry.name] ?? entry.name;
    const dest = path.join(targetDir, destName);

    if (entry.isDirectory()) {
      await copyLocalTemplate(src, dest);
    } else if (entry.isSymbolicLink()) {
      // 极少出现；按符号链接本身拷贝，避免读链目标。
      const linkTarget = await fs.readlink(src);
      await fs.symlink(linkTarget, dest);
    } else {
      await fs.copy(src, dest);
    }
  }
}
