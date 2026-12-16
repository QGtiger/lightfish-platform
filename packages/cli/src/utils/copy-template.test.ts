import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { copyLocalTemplate } from "./copy-template";

describe("copyLocalTemplate", () => {
  let srcDir: string;
  let destDir: string;

  beforeEach(() => {
    srcDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-src-"));
    destDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-dest-"));
    // 清空 dest，模拟 assertCanCreateProject 后的干净目录。
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(destDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(destDir, { recursive: true, force: true });
  });

  it("递归拷贝普通文件与隐藏文件", async () => {
    fs.writeFileSync(path.join(srcDir, "package.json"), "{}");
    fs.writeFileSync(path.join(srcDir, ".gitignore"), "node_modules\n");
    fs.mkdirSync(path.join(srcDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, "src", "main.ts"), "export {};\n");

    await copyLocalTemplate(srcDir, destDir);

    expect(fs.existsSync(path.join(destDir, "package.json"))).toBe(true);
    expect(fs.existsSync(path.join(destDir, ".gitignore"))).toBe(true);
    expect(fs.existsSync(path.join(destDir, "src", "main.ts"))).toBe(true);
  });

  it("跳过 .git / node_modules / dist", async () => {
    fs.mkdirSync(path.join(srcDir, ".git"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, ".git", "config"), "secret");
    fs.mkdirSync(path.join(srcDir, "node_modules"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, "node_modules", "pkg.json"), "{}");
    fs.mkdirSync(path.join(srcDir, "dist"), { recursive: true });
    fs.writeFileSync(path.join(srcDir, "dist", "out.js"), "build");
    fs.writeFileSync(path.join(srcDir, "keep.txt"), "keep");

    await copyLocalTemplate(srcDir, destDir);

    expect(fs.existsSync(path.join(destDir, ".git"))).toBe(false);
    expect(fs.existsSync(path.join(destDir, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(destDir, "dist"))).toBe(false);
    expect(fs.existsSync(path.join(destDir, "keep.txt"))).toBe(true);
  });

  it("保留文件内容", async () => {
    fs.writeFileSync(path.join(srcDir, "a.txt"), "hello");
    await copyLocalTemplate(srcDir, destDir);
    expect(fs.readFileSync(path.join(destDir, "a.txt"), "utf8")).toBe("hello");
  });

  it("把暂存名 _gitignore 还原为 .gitignore（dist 发布模式）", async () => {
    fs.writeFileSync(path.join(srcDir, "_gitignore"), "node_modules\n");
    await copyLocalTemplate(srcDir, destDir);
    expect(fs.existsSync(path.join(destDir, "_gitignore"))).toBe(false);
    expect(fs.existsSync(path.join(destDir, ".gitignore"))).toBe(true);
    expect(fs.readFileSync(path.join(destDir, ".gitignore"), "utf8")).toBe("node_modules\n");
  });

  it("源码模式下 .gitignore 原名拷贝（不命中还原映射）", async () => {
    fs.writeFileSync(path.join(srcDir, ".gitignore"), "dist\n");
    await copyLocalTemplate(srcDir, destDir);
    expect(fs.existsSync(path.join(destDir, ".gitignore"))).toBe(true);
  });
});
