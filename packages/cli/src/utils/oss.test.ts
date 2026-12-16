import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { uploadDist, walkDir, withPrefix, type OssClient } from "./oss";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-oss-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("withPrefix", () => {
  it("无前缀时原样返回 key", () => {
    expect(withPrefix("", "index.html")).toBe("index.html");
  });

  it("拼接前缀", () => {
    expect(withPrefix("app/20260715", "index.html")).toBe("app/20260715/index.html");
  });

  it("去掉前缀首尾斜杠", () => {
    expect(withPrefix("/app/20260715/", "assets/x.js")).toBe("app/20260715/assets/x.js");
  });
});

describe("walkDir", () => {
  it("递归遍历目录返回相对 key", () => {
    fs.writeFileSync(path.join(tmpDir, "index.html"), "x");
    fs.mkdirSync(path.join(tmpDir, "assets"));
    fs.writeFileSync(path.join(tmpDir, "assets", "a.js"), "y");
    const files = walkDir(tmpDir);
    const keys = files.map((f) => f.key).sort();
    expect(keys).toEqual(["assets/a.js", "index.html"]);
    const indexEntry = files.find((f) => f.key === "index.html");
    expect(indexEntry?.localPath).toBe(path.join(tmpDir, "index.html"));
  });

  it("不存在的目录返回空数组", () => {
    expect(walkDir(path.join(tmpDir, "nope"))).toEqual([]);
  });
});

describe("uploadDist", () => {
  function setupDist() {
    fs.writeFileSync(path.join(tmpDir, "index.html"), "x");
    fs.mkdirSync(path.join(tmpDir, "assets"));
    fs.writeFileSync(path.join(tmpDir, "assets", "a.js"), "y");
  }

  function mockClient(put: (key: string) => { res: { status: number } }): OssClient {
    return { put: vi.fn((key: string) => Promise.resolve(put(key))) };
  }

  it("全部成功时 ok 计数正确,且 key 带前缀", async () => {
    setupDist();
    const client = mockClient(() => ({ res: { status: 200 } }));
    const result = await uploadDist(
      { region: "r", bucket: "b", accessKeyId: "k", accessKeySecret: "s", objectPrefix: "app/v1", distDir: tmpDir },
      client,
    );
    expect(result).toEqual({ ok: 2, fail: 0 });
    const keys = (client.put as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).sort();
    expect(keys).toEqual(["app/v1/assets/a.js", "app/v1/index.html"]);
  });

  it("put 抛错时计入 fail 且不中断", async () => {
    setupDist();
    const client: OssClient = {
      put: vi.fn((key: string) =>
        key.endsWith("a.js") ? Promise.reject(new Error("boom")) : Promise.resolve({ res: { status: 200 } }),
      ),
    };
    const result = await uploadDist(
      { region: "r", bucket: "b", accessKeyId: "k", accessKeySecret: "s", objectPrefix: "app/v1", distDir: tmpDir },
      client,
    );
    expect(result).toEqual({ ok: 1, fail: 1 });
  });

  it("非 200 状态计入 fail", async () => {
    setupDist();
    const client = mockClient(() => ({ res: { status: 403 } }));
    const result = await uploadDist(
      { region: "r", bucket: "b", accessKeyId: "k", accessKeySecret: "s", objectPrefix: "app/v1", distDir: tmpDir },
      client,
    );
    expect(result).toEqual({ ok: 0, fail: 2 });
  });
});
