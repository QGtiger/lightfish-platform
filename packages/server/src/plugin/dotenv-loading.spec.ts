import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { config as loadEnvFile } from "dotenv";

// 锁定 dotenv 加载语义中最关键的一条：非覆盖式。
// 发布客户端注入的线上库连接串走的是 shell/子进程环境变量——如果 .env
// 会覆盖已存在的 process.env，发布迁移就会被项目里的开发库连接串劫持。
const KEY = "DEPLOY_DATABASE_URL";

function makeEnvDir(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "dotenv-lock-"));
  writeFileSync(join(dir, ".env"), content);
  return dir;
}

beforeEach(() => {
  delete process.env[KEY];
});

afterEach(() => {
  delete process.env[KEY];
});

describe("dotenv 非覆盖语义（发布注入安全性依赖）", () => {
  it("缺失键被 .env 填充", () => {
    const dir = makeEnvDir(`${KEY}=from-env-file\n`);
    loadEnvFile({ path: join(dir, ".env") });
    expect(process.env[KEY]).toBe("from-env-file");
  });

  it("已存在的 process.env 键不被 .env 覆盖", () => {
    const dir = makeEnvDir(`${KEY}=from-env-file\n`);
    process.env[KEY] = "injected-prod";
    loadEnvFile({ path: join(dir, ".env") });
    expect(process.env[KEY]).toBe("injected-prod");
  });
});
