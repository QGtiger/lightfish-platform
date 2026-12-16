import path from "node:path";
import fs from "fs-extra";

/** 不需要替换的目录名。 */
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  ".cache",
  "coverage",
]);

/** 二进制 / 资源文件扩展名（不需要做文本替换）。 */
const SKIP_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".ico",
  ".webp",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".otf",
  ".mp4",
  ".webm",
  ".mp3",
  ".wav",
  ".zip",
  ".gz",
  ".tar",
  ".7z",
  ".lock",
]);

/**
 * 递归遍历目录，将其中所有文本文件里的 token 替换为 value。
 * 跳过 .git、node_modules、dist、二进制文件等。
 */
export async function replaceToken(
  targetDir: string,
  token: string,
  value: string,
): Promise<void> {
  const entries = await fs.readdir(targetDir);

  for (const entry of entries) {
    const fullPath = path.join(targetDir, entry);
    const stat = await fs.stat(fullPath);

    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(entry)) continue;
      await replaceToken(fullPath, token, value);
      continue;
    }

    const ext = path.extname(entry).toLowerCase();
    if (SKIP_EXTS.has(ext)) continue;

    try {
      const content = await fs.readFile(fullPath, "utf8");
      if (content.includes(token)) {
        const replaced = content.replaceAll(token, value);
        await fs.writeFile(fullPath, replaced, "utf8");
        console.log(`  [replace] ${entry}`);
      }
    } catch {
      // 文件可能不是文本格式（readFile utf8 会抛错），跳过
    }
  }
}
