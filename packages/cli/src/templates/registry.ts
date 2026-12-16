/** 内置模板条目：id 供 CLI 参数使用，localDir 指向内置副本，repo 作为 git 兜底/远程源。 */
export interface TemplateEntry {
  id: string;
  label: string;
  /**
   * 内置模板副本目录名（相对于 packages/cli/templates 或 dist/templates）。
   * 运行时由 builtin-template-dir 解析为绝对路径；存在则优先本地拷贝。
   */
  localDir?: string;
  /**
   * git 仓库源：建议带 #分支，省略时使用仓库默认分支。
   * 用于 --remote 强制拉取，或内置副本缺失时兜底。
   * 例：QGtiger/template-vite-server#main
   * 或：https://github.com/QGtiger/template-vite-server#main
   */
  repo?: string;
}

/**
 * CLI 内置模板列表。模板实现维护在各自 Git 仓库，本地副本随包发布。
 * 用 `pnpm sync:template` 从源仓库同步 localDir 副本。
 */
export const BUILTIN_TEMPLATES: TemplateEntry[] = [
  {
    id: "react-vite",
    label: "React + Vite",
    localDir: "react-vite",
    repo: "QGtiger/template-vite-server#main",
  },
];

/** 多模板且未显式指定时，--yes 与默认交互使用的模板 id。 */
export const DEFAULT_TEMPLATE_ID = BUILTIN_TEMPLATES[0]?.id;

export function getTemplateById(id: string): TemplateEntry | undefined {
  return BUILTIN_TEMPLATES.find((entry) => entry.id === id);
}

export function listTemplateIds(): string[] {
  return BUILTIN_TEMPLATES.map((entry) => entry.id);
}
