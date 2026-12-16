/** 内置模板条目：id 供 CLI 参数使用，localDir 指向内置副本（模板的唯一来源，直接编辑 templates/<id> 并随 @lightfish/cli 版本发布）。 */
export interface TemplateEntry {
  id: string;
  label: string;
  /**
   * 内置模板副本目录名（相对于 packages/cli/templates 或 dist/templates）。
   * 运行时由 builtin-template-dir 解析为绝对路径；存在则优先本地拷贝。
   */
  localDir: string;
}

/** CLI 内置模板列表。内置副本是唯一模板来源，直接编辑 templates/<id>，随 @lightfish/cli 版本发布。 */
export const BUILTIN_TEMPLATES: TemplateEntry[] = [
  {
    id: "react-vite",
    label: "React + Vite",
    localDir: "react-vite",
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
