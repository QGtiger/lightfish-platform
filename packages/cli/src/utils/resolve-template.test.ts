import { describe, expect, it, vi, beforeEach } from "vitest";

// 用 mock 控制「内置副本是否存在」，保持测试与真实文件系统解耦。
vi.mock("./builtin-template-dir", () => ({
  resolveBuiltinTemplateDir: vi.fn(),
}));

import { resolveBuiltinTemplateDir } from "./builtin-template-dir";
import { resolveTemplate } from "./resolve-template";

const mockedResolveDir = vi.mocked(resolveBuiltinTemplateDir);
const LOCAL_DIR = "/fake/templates/react-vite";
const REPO = "QGtiger/template-vite-server#main";

beforeEach(() => {
  mockedResolveDir.mockReset();
});

describe("resolveTemplate", () => {
  it("默认走本地副本（单项内置模板，不触发交互）", async () => {
    mockedResolveDir.mockReturnValue(LOCAL_DIR);
    const result = await resolveTemplate({});
    expect(result).toEqual({ type: "local", dir: LOCAL_DIR, id: "react-vite" });
  });

  it("--remote 强制走 git，即使本地副本存在", async () => {
    mockedResolveDir.mockReturnValue(LOCAL_DIR);
    const result = await resolveTemplate({ remote: true });
    expect(result).toEqual({ type: "git", repo: REPO, id: "react-vite" });
  });

  it("本地副本缺失时回退 git", async () => {
    mockedResolveDir.mockReturnValue(undefined);
    const result = await resolveTemplate({});
    expect(result).toEqual({ type: "git", repo: REPO, id: "react-vite" });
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

  it("--remote 与本地缺失同时成立时走 git", async () => {
    mockedResolveDir.mockReturnValue(undefined);
    const result = await resolveTemplate({ remote: true });
    expect(result.type).toBe("git");
  });
});
