#!/usr/bin/env node
// 构建后置脚本：把 packages/cli/templates/ 拷贝到 dist/templates/，
// 使内置模板随发布包（files 含 dist）一起分发，运行时按 dist 相对路径定位。
//
// npm pack 会剥离 .gitignore 等 dotfile，导致发布包里模板缺失 .gitignore。
// 因此拷贝到 dist 时把这些 dotfile 改名为 _gitignore 等（npm 不剥离），
// copyLocalTemplate 拷贝到用户项目时再还原成 .gitignore。

import path from "node:path";
import fs from "fs-extra";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const srcDir = path.join(pkgRoot, "templates");
const destDir = path.join(pkgRoot, "dist", "templates");

// npm pack 默认剥离的 git 相关 dotfile → 暂存名（前缀 _ 替代前缀 .）。
// 与 copy-template.ts 的 RESTORE_MAP 互为逆映射，两边需同步维护。
const STASH_MAP = {
  ".gitignore": "_gitignore",
  ".gitattributes": "_gitattributes",
  ".npmignore": "_npmignore",
  ".gitkeep": "_gitkeep",
};

if (!fs.existsSync(srcDir)) {
  console.warn(`[copy-templates] 源目录不存在：${srcDir}，跳过（可能未同步模板）。`);
  process.exit(0);
}

await fs.remove(destDir);
await fs.ensureDir(destDir);
await fs.copy(srcDir, destDir);
await stashDotfiles(destDir);

console.log(`[copy-templates] 已拷贝 ${srcDir} -> ${destDir}`);

// 递归把 .gitignore 等改名为 _gitignore，绕过 npm pack 的 dotfile 剥离。
async function stashDotfiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const cur = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await stashDotfiles(cur);
      continue;
    }
    const stashed = STASH_MAP[entry.name];
    if (stashed) {
      const next = path.join(dir, stashed);
      await fs.rename(cur, next);
    }
  }
}
