import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectBuild } from "./build";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-build-"));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("detectBuild", () => {
  it("空目录:都未检测到", () => {
    expect(detectBuild(tmpDir)).toEqual({ vite: false, server: false });
  });

  it("vite.config.ts 存在时检测到 vite", () => {
    fs.writeFileSync(path.join(tmpDir, "vite.config.ts"), "export default {}");
    expect(detectBuild(tmpDir)).toEqual({ vite: true, server: false });
  });

  it("package.json 依赖含 vite 时检测到 vite", () => {
    fs.writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ name: "x", devDependencies: { vite: "^5" } }),
    );
    expect(detectBuild(tmpDir).vite).toBe(true);
  });

  it("lightfish-server.config.js 存在时检测到 server", () => {
    fs.writeFileSync(path.join(tmpDir, "lightfish-server.config.js"), "export default {}");
    expect(detectBuild(tmpDir).server).toBe(true);
  });

  it("server config 各扩展名都识别", () => {
    for (const ext of ["ts", "mjs", "cjs"]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-build-"));
      fs.writeFileSync(path.join(dir, `lightfish-server.config.${ext}`), "export default {}");
      expect(detectBuild(dir).server).toBe(true);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("vite + server 同时存在时两者都检测到", () => {
    fs.writeFileSync(path.join(tmpDir, "vite.config.ts"), "export default {}");
    fs.writeFileSync(path.join(tmpDir, "lightfish-server.config.js"), "export default {}");
    expect(detectBuild(tmpDir)).toEqual({ vite: true, server: true });
  });
});
