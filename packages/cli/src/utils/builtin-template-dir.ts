import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 解析内置模板副本的绝对目录。
 *
 * 注意：tsup（--splitting false）会把本模块内联进入口产物，因此运行时
 * import.meta.url 指向入口文件而非 utils 子目录，dirname 需按入口位置推导。
 * 兼容两种运行模式：
 *   - 产物模式（bundled 入口，dirname=dist）：dist/templates/<localDir>
 *     （发布包仅含 dist/，模板由 copy-templates 拷到 dist/templates）
 *   - 源码模式（tsx 直跑 src，dirname=src/utils）：../../templates/<localDir>
 *     → packages/cli/templates/<localDir>
 *
 * 返回存在的目录路径；不存在返回 undefined（调用方据此回退 git 拉取）。
 */
export function resolveBuiltinTemplateDir(localDir: string): string | undefined {
  const candidates = [
    // 产物模式：dirname=dist -> dist/templates/<localDir>
    path.resolve(dirname, "templates", localDir),
    // 源码模式：dirname=src/utils -> packages/cli/templates/<localDir>
    path.resolve(dirname, "..", "..", "templates", localDir),
  ];

  return candidates.find((candidate) => fs.existsSync(candidate));
}
