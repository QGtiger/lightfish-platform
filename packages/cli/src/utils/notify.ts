/** 通知部署 API 的 body 结构(与 CI 工作流契约一致)。 */
export interface NotifyPayload {
  id: string;
  /** version 作为 JSON number 发送,需为纯数字字符串。 */
  version: number;
  ossIndexUrl: string;
  note?: string;
  domain?: string;
}

export interface NotifyOptions {
  apiUrl: string;
  payload: NotifyPayload;
  /** 管理令牌(ADMIN_TOKEN):登记接口受 AdminGuard 保护,请求头携带 Authorization: Bearer。 */
  adminToken: string;
  /** 可注入 fetch 实现,便于测试;默认用全局 fetch。 */
  fetchImpl?: typeof fetch;
}

/**
 * POST 部署结果到部署 API,校验返回 success===true。
 * HTTP 非 2xx、success 不为 true、或响应非 JSON 均抛错。
 */
export async function notifyDeploy(options: NotifyOptions): Promise<void> {
  const fetchFn = options.fetchImpl ?? fetch;
  const body = JSON.stringify(options.payload);
  console.log(`[publish] POST ${options.apiUrl}`);
  console.log(`[publish] body: ${body}`);

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.adminToken) headers.Authorization = `Bearer ${options.adminToken}`;

  let res: Response;
  try {
    res = await fetchFn(options.apiUrl, {
      method: "POST",
      headers,
      body,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`部署 API 请求失败:${message}`);
  }

  if (!res.ok) {
    throw new Error(`部署 API 返回 HTTP ${res.status}`);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error("部署 API 响应非 JSON");
  }

  console.log(`[publish] response: ${JSON.stringify(data)}`);

  if (typeof (data as { success?: unknown })?.success !== "boolean" || (data as { success: boolean }).success !== true) {
    throw new Error("部署 API 未返回 success=true");
  }
}
