import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildNotifyPayload, generateVersion, resolveAppName } from "./publish";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-publish-"));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("generateVersion", () => {
  it("UTC 时间戳 YYYYMMDDHHmmss 纯数字", () => {
    const v = generateVersion(new Date("2026-07-15T12:34:56.789Z"));
    expect(v).toBe("20260715123456");
    expect(v).toMatch(/^\d{14}$/);
  });
});

describe("resolveAppName", () => {
  it("--app 优先级最高", () => {
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "pkg-name" }));
    expect(resolveAppName({ cwd: tmpDir, app: "explicit" })).toBe("explicit");
  });

  it("package.json name 兜底,且去掉 @scope/", () => {
    fs.writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ name: "@scope/my-app" }),
    );
    expect(resolveAppName({ cwd: tmpDir })).toBe("my-app");
  });

  it("无 scope 的包名原样使用", () => {
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "plain-app" }));
    expect(resolveAppName({ cwd: tmpDir })).toBe("plain-app");
  });

  it("都缺失时抛错", () => {
    expect(() => resolveAppName({ cwd: tmpDir })).toThrow(/APP_NAME/);
  });
});

describe("buildNotifyPayload", () => {
  const base = { appName: "app", version: "20260715123456", ossIndexUrl: "https://cdn/app/v/index.html" };

  it("domain 由 appName 派生为 <app>.lightfish.top,note 省略时不纳入", () => {
    const payload = buildNotifyPayload(base);
    expect(payload).toEqual({
      id: "app",
      version: 20260715123456,
      ossIndexUrl: "https://cdn/app/v/index.html",
      domain: "app.lightfish.top",
    });
    expect(payload).not.toHaveProperty("note");
  });

  it("传入 note 时纳入", () => {
    const payload = buildNotifyPayload({ ...base, note: "release notes" });
    expect(payload.note).toBe("release notes");
  });

  it("domain 随 appName 变化", () => {
    const payload = buildNotifyPayload({ ...base, appName: "my-shop" });
    expect(payload.domain).toBe("my-shop.lightfish.top");
  });

  it("version 转为 number", () => {
    const payload = buildNotifyPayload(base);
    expect(typeof payload.version).toBe("number");
  });

  it("note 为空字符串时省略", () => {
    const payload = buildNotifyPayload({ ...base, note: "" });
    expect(payload).not.toHaveProperty("note");
  });
});
