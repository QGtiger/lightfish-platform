import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifyDeploy } from "./notify";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

function mockResponse(opts: { ok?: boolean; status?: number; json?: unknown }) {
  const res = {
    ok: opts.ok ?? true,
    status: opts.status ?? 200,
    json: async () => opts.json ?? { success: true },
  };
  return vi.fn(async () => res) as unknown as typeof fetch;
}

describe("notifyDeploy", () => {
  const payload = { id: "app", version: 1, ossIndexUrl: "https://cdn/app/1/index.html" };

  it("success=true 时正常完成，且请求头携带 Bearer 管理令牌", async () => {
    const fetchImpl = mockResponse({ json: { success: true } });
    await expect(
      notifyDeploy({ apiUrl: "https://deploy", payload, adminToken: "tok-123", fetchImpl }),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://deploy",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(payload),
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          Authorization: "Bearer tok-123",
        }),
      }),
    );
  });

  it("success 非 true 时抛错", async () => {
    const fetchImpl = mockResponse({ json: { success: false } });
    await expect(
      notifyDeploy({ apiUrl: "https://deploy", payload, adminToken: "tok", fetchImpl }),
    ).rejects.toThrow(/success=true/);
  });

  it("HTTP 非 2xx 时抛错", async () => {
    const fetchImpl = mockResponse({ ok: false, status: 500, json: {} });
    await expect(
      notifyDeploy({ apiUrl: "https://deploy", payload, adminToken: "tok", fetchImpl }),
    ).rejects.toThrow(/HTTP 500/);
  });

  it("网络错误时抛错", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(
      notifyDeploy({ apiUrl: "https://deploy", payload, adminToken: "tok", fetchImpl }),
    ).rejects.toThrow(/网络 down|请求失败/);
  });

  it("响应非 JSON 时抛错", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("not json");
      },
    })) as unknown as typeof fetch;
    await expect(
      notifyDeploy({ apiUrl: "https://deploy", payload, adminToken: "tok", fetchImpl }),
    ).rejects.toThrow(/非 JSON/);
  });
});
