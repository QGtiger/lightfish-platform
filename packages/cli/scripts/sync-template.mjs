#!/usr/bin/env node
// 从 template-vite-server 仓库同步模板源到 packages/cli/templates/<id>。
// 仅同步 git 跟踪文件（用 git archive 导出），自动排除 .git/node_modules/dist。
//
// 注意：模板以内置副本（templates/react-vite）为准，本脚本只在需要从源仓库
// 重新导出时使用。迁移进 lightfish-platform 后不再假设源仓库是兄弟目录，
// 必须显式指定源路径：
//   TEMPLATE_SOURCE_DIR=/path/to/repo node scripts/sync-template.mjs
//   node scripts/sync-template.mjs /path/to/repo  # 位置参数覆盖

import path from "node:path";
import { execa } from "execa";
import fs from "fs-extra";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");

// 模板 id -> 目标目录名（与 registry.ts 的 localDir 对应）。
const TEMPLATE_ID = "react-vite";
const destDir = path.join(pkgRoot, "templates", TEMPLATE_ID);

const sourceDir = process.env.TEMPLATE_SOURCE_DIR || process.argv[2];

if (!sourceDir) {
  console.error(`[sync-template] 未指定源仓库路径（TEMPLATE_SOURCE_DIR 或位置参数）。`);
  console.error(`[sync-template] 模板以内置副本 templates/${TEMPLATE_ID} 为准；仅在需要从 template-vite-server 源仓库重新导出时才运行本脚本。`);
  process.exit(1);
}

if (!fs.existsSync(path.join(sourceDir, ".git"))) {
  console.error(`[sync-template] 源不是 git 仓库（缺少 .git）：${sourceDir}`);
  console.error(`[sync-template] 请确认 template-vite-server 仓库在本机的位置后再试。`);
  process.exit(1);
}

console.log(`[sync-template] 源：${sourceDir}`);
console.log(`[sync-template] 目标：${destDir}`);

// 清空旧目录后重新导出，避免历史残留文件。
await fs.remove(destDir);
await fs.ensureDir(destDir);

// git archive HEAD 导出 git 跟踪文件，天然排除 node_modules/dist/.git。
// 输出 tar 流作为 buffer 喂给 tar 解包，跨 shell 管道更稳。
const archive = await execa("git", ["-C", sourceDir, "archive", "HEAD"], {
  encoding: "buffer",
  stdout: "pipe",
});
await execa("tar", ["-x", "-C", destDir], { input: archive.stdout });

const count = await countFiles(destDir);
console.log(`[sync-template] 同步完成，共 ${count} 个文件。`);

async function countFiles(dir) {
  let n = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      n += await countFiles(full);
    } else {
      n += 1;
    }
  }
  return n;
}
