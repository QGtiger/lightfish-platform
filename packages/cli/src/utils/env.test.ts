import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_BASE_ROOT,
  getRequiredEnvNames,
  loadDotenv,
  resolvePublishEnv,
} from "./env";

describe("getRequiredEnvNames", () => {
  it("基础四项始终必需（Secret 用正确拼法）", () => {
    expect(getRequiredEnvNames({ notify: false, serverDetected: false })).toEqual([
      "OSS_REGION",
      "OSS_BUCKET",
      "OSS_ACCESS_KEYID",
      "OSS_ACCESS_KEYSECRET",
    ]);
  });

  it("通知开启时追加 DEPLOY_API_URL 与 ADMIN_TOKEN", () => {
    const names = getRequiredEnvNames({ notify: true, serverDetected: false });
    expect(names).toContain("DEPLOY_API_URL");
    expect(names).toContain("ADMIN_TOKEN");
  });

  it("检测到 server 时追加发布迁移目标 DEPLOY_DATABASE_URL", () => {
    expect(getRequiredEnvNames({ notify: false, serverDetected: true })).toContain("DEPLOY_DATABASE_URL");
  });
});

describe("resolvePublishEnv", () => {
  const fullEnv = {
    OSS_REGION: "oss-cn-beijing",
    OSS_BUCKET: "bucket",
    OSS_ACCESS_KEYID: "kid",
    OSS_ACCESS_KEYSECRET: "ksec",
    ADMIN_TOKEN: "tok",
    DEPLOY_API_URL: "https://deploy.example",
    DEPLOY_DATABASE_URL: "postgres://prod-db",
    BASE_ROOT: "https://cdn.example.com",
  };

  it("全部就绪时解析成功", () => {
    const env = resolvePublishEnv({ notify: true, serverDetected: true }, fullEnv);
    expect(env.ossRegion).toBe("oss-cn-beijing");
    expect(env.adminToken).toBe("tok");
    expect(env.deployApiUrl).toBe("https://deploy.example");
    expect(env.deployDatabaseUrl).toBe("postgres://prod-db");
    expect(env.baseRoot).toBe("https://cdn.example.com");
  });

  it("缺必需项时抛错并列出缺失变量", () => {
    expect(() =>
      resolvePublishEnv({ notify: false, serverDetected: false }, {
        OSS_REGION: "oss-cn-beijing",
      }),
    ).toThrow(/OSS_BUCKET.*OSS_ACCESS_KEYID.*OSS_ACCESS_KEYSECRET/);
  });

  it("Secret 只配新拼法 OSS_ACCESS_KEYSECRET 时通过", () => {
    const env = resolvePublishEnv({ notify: false, serverDetected: false }, {
      OSS_REGION: "r",
      OSS_BUCKET: "b",
      OSS_ACCESS_KEYID: "k",
      OSS_ACCESS_KEYSECRET: "new-spelling",
    });
    expect(env.ossAccessKeySecret).toBe("new-spelling");
  });

  it("Secret 只配旧拼法 OSS_ACCESS_KEYSECRECT 时兼容通过", () => {
    const env = resolvePublishEnv({ notify: false, serverDetected: false }, {
      OSS_REGION: "r",
      OSS_BUCKET: "b",
      OSS_ACCESS_KEYID: "k",
      OSS_ACCESS_KEYSECRECT: "old-spelling",
    });
    expect(env.ossAccessKeySecret).toBe("old-spelling");
  });

  it("Secret 新旧都缺时报错列出 OSS_ACCESS_KEYSECRET", () => {
    expect(() =>
      resolvePublishEnv({ notify: false, serverDetected: false }, {
        OSS_REGION: "r",
        OSS_BUCKET: "b",
        OSS_ACCESS_KEYID: "k",
      }),
    ).toThrow(/OSS_ACCESS_KEYSECRET/);
  });

  it("通知开启但缺 ADMIN_TOKEN 时报错", () => {
    expect(() =>
      resolvePublishEnv({ notify: true, serverDetected: false }, {
        OSS_REGION: "r",
        OSS_BUCKET: "b",
        OSS_ACCESS_KEYID: "k",
        OSS_ACCESS_KEYSECRET: "s",
        DEPLOY_API_URL: "https://deploy.example",
      }),
    ).toThrow(/ADMIN_TOKEN/);
  });

  it("通知关闭时不要求 DEPLOY_API_URL", () => {
    const env = resolvePublishEnv({ notify: false, serverDetected: false }, {
      OSS_REGION: "r",
      OSS_BUCKET: "b",
      OSS_ACCESS_KEYID: "k",
      OSS_ACCESS_KEYSECRECT: "s",
    });
    expect(env.deployApiUrl).toBeUndefined();
  });

  it("非 server 时不要求发布迁移目标", () => {
    const env = resolvePublishEnv({ notify: false, serverDetected: false }, {
      OSS_REGION: "r",
      OSS_BUCKET: "b",
      OSS_ACCESS_KEYID: "k",
      OSS_ACCESS_KEYSECRECT: "s",
    });
    expect(env.deployDatabaseUrl).toBeUndefined();
  });

  it("BASE_ROOT 缺失时用默认值", () => {
    const env = resolvePublishEnv(
      { notify: false, serverDetected: false },
      { OSS_REGION: "r", OSS_BUCKET: "b", OSS_ACCESS_KEYID: "k", OSS_ACCESS_KEYSECRECT: "s" },
    );
    expect(env.baseRoot).toBe(DEFAULT_BASE_ROOT);
  });
});

describe("loadDotenv", () => {
  let tmpDir: string;
  const keys: string[] = ["FOO", "BAR", "BAZ"];

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lightfish-env-"));
    for (const k of keys) delete process.env[k];
  });

  afterEach(() => {
    for (const k of keys) delete process.env[k];
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("加载 .env 并回填 process.env", () => {
    fs.writeFileSync(path.join(tmpDir, ".env"), "FOO=from-env\n");
    loadDotenv({ cwd: tmpDir });
    expect(process.env.FOO).toBe("from-env");
  });

  it(".env.local 覆盖 .env", () => {
    fs.writeFileSync(path.join(tmpDir, ".env"), "FOO=base\nBAR=keep\n");
    fs.writeFileSync(path.join(tmpDir, ".env.local"), "FOO=local\n");
    loadDotenv({ cwd: tmpDir });
    expect(process.env.FOO).toBe("local");
    expect(process.env.BAR).toBe("keep");
  });

  it("已存在的 process.env 不被 .env 覆盖", () => {
    process.env.FOO = "already-set";
    fs.writeFileSync(path.join(tmpDir, ".env"), "FOO=should-not-win\n");
    loadDotenv({ cwd: tmpDir });
    expect(process.env.FOO).toBe("already-set");
  });

  it("传入 envPath 时只加载该文件", () => {
    fs.writeFileSync(path.join(tmpDir, ".env"), "FOO=ignored\n");
    fs.writeFileSync(path.join(tmpDir, "custom.env"), "BAR=custom-only\n");
    loadDotenv({ cwd: tmpDir, envPath: "custom.env" });
    expect(process.env.FOO).toBeUndefined();
    expect(process.env.BAR).toBe("custom-only");
  });
});
