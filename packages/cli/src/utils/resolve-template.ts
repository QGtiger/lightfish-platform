import prompts from "prompts";
import {
  BUILTIN_TEMPLATES,
  DEFAULT_TEMPLATE_ID,
  getTemplateById,
  listTemplateIds,
  type TemplateEntry,
} from "../templates/registry";
import { resolveBuiltinTemplateDir } from "./builtin-template-dir";

export interface ResolveTemplateOptions {
  /** 内置模板 id（如 react-vite）。 */
  template?: string;
  /** 强制走 git 拉取内置模板，忽略本地副本。 */
  remote?: boolean;
  yes?: boolean;
}

/** 解析后的模板来源：本地副本或 git 仓库。 */
export type ResolvedTemplate =
  | { type: "local"; dir: string; id: string }
  | { type: "git"; repo: string; id: string };

// 内置模板多于一项且未传 --template 时，交互选择模板 id。
async function promptTemplateId(): Promise<string> {
  const { templateId } = await prompts(
    {
      type: "select",
      name: "templateId",
      message: "选择项目模板",
      choices: BUILTIN_TEMPLATES.map((entry) => ({
        title: entry.label,
        value: entry.id,
      })),
    },
    {
      onCancel() {
        throw new Error("已取消创建项目");
      },
    },
  );

  if (!templateId) {
    throw new Error("未选择模板");
  }

  return templateId;
}

// 选定内置模板 entry：--template > 单项默认 > 多项 --yes 默认 > 交互选择。
async function selectEntry(options: ResolveTemplateOptions): Promise<TemplateEntry> {
  if (options.template) {
    const entry = getTemplateById(options.template);
    if (!entry) {
      throw new Error(`未知模板：${options.template}。可选：${listTemplateIds().join("、")}`);
    }
    return entry;
  }

  // 仅一项内置模板时直接使用，避免多余交互。
  if (BUILTIN_TEMPLATES.length === 1) {
    const entry = getTemplateById(DEFAULT_TEMPLATE_ID ?? BUILTIN_TEMPLATES[0].id);
    if (!entry) {
      throw new Error("内置模板列表为空");
    }
    return entry;
  }

  // 多项且 --yes：用默认模板 id，跳过选择。
  if (options.yes) {
    const entry = getTemplateById(DEFAULT_TEMPLATE_ID ?? BUILTIN_TEMPLATES[0].id);
    if (!entry) {
      throw new Error("内置模板列表为空");
    }
    return entry;
  }

  const templateId = await promptTemplateId();
  const entry = getTemplateById(templateId);
  if (!entry) {
    throw new Error(`未知模板：${templateId}`);
  }
  return entry;
}

/**
 * 解析最终模板来源。
 * 策略：
 *   1. 选定内置 entry（--template / 单项默认 / --yes / 交互）。
 *   2. --remote 或本地副本缺失 → 走 git（entry.repo）。
 *   3. 否则走本地副本（entry.localDir 解析出的目录）。
 */
export async function resolveTemplate(
  options: ResolveTemplateOptions,
): Promise<ResolvedTemplate> {
  const entry = await selectEntry(options);

  if (!options.remote && entry.localDir) {
    const dir = resolveBuiltinTemplateDir(entry.localDir);
    if (dir) {
      return { type: "local", dir, id: entry.id };
    }
    console.warn(`[template] 内置模板副本缺失（${entry.localDir}），回退到 git 拉取。`);
  }

  if (!entry.repo) {
    throw new Error(`模板 ${entry.id} 未配置 git 源，且本地副本不可用`);
  }

  return { type: "git", repo: entry.repo, id: entry.id };
}
