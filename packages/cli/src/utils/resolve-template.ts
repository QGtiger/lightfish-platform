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
  yes?: boolean;
}

/** 解析后的模板来源：内置本地副本（唯一来源）。 */
export type ResolvedTemplate = { type: "local"; dir: string; id: string };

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
 * 解析模板来源。内置本地副本是唯一来源；副本缺失属于发布 packaging 事故，
 * 直接报错提示重装，而不是静默降级到某个可能过时的远程副本。
 */
export async function resolveTemplate(
  options: ResolveTemplateOptions,
): Promise<ResolvedTemplate> {
  const entry = await selectEntry(options);
  const dir = resolveBuiltinTemplateDir(entry.localDir);
  if (!dir) {
    throw new Error(
      `内置模板副本缺失（${entry.localDir}）。模板以 @lightfish/cli 包内副本为唯一来源，请重新安装 @lightfish/cli。`,
    );
  }
  return { type: "local", dir, id: entry.id };
}
