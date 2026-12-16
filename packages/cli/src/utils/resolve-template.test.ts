import { describe, expect, it, vi, beforeEach } from "vitest";

// 用 mock 控制「内置副本是否存在」，保持测试与真实文件系统解耦。
vi.mock("./builtin-template-dir", () => ({
  resolveBuiltinTemplateDir: vi.fn(),
}));

import { resolveBuiltinTemplateDir } from "./builtin-template-dir";
import { resolveTemplate } from "./resolve-template";

const mockedResolveDir = vi.mocked(resolveBuiltinTemplateDir);
const LOCAL_DIR = "/fake/templates/react-vite";

beforeEach(() => {
  mockedResolveDir.mockReset();
});

describe("resolveTemplate", () => {
  it("默认走本地副本（单项内置模板，不触发交互）", async () => {
    mockedResolveDir.mockReturnValue(LOCAL_DIR);
    const result = await resolveTemplate({});
    expect(result).toEqual({ type: "local", dir: LOCAL_DIR, id: "react-vite" });
  });

  it("--template 指定内置 id 走本地副本", async () => {
    mockedResolveDir.mockReturnValue(LOCAL_DIR);
    const result = await resolveTemplate({ template: "react-vite" });
    expect(result.type).toBe("local");
  });

  it("未知 --template 抛错并列出可选项", async () => {
    mockedResolveDir.mockReturnValue(LOCAL_DIR);
    await expect(resolveTemplate({ template: "nope" })).rejects.toThrow(/未知模板：nope/);
  });

  it("内置副本缺失时报错并指引重装（不再回退远程仓库）", async () => {
    mockedResolveDir.mockReturnValue(undefined);
    await expect(resolveTemplate({})).rejects.toThrow(/内置模板副本缺失.*重新安装/);
  });
});
