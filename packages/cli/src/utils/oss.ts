import OSS from "ali-oss";
import fs from "node:fs";
import path from "node:path";

/** 上传所需的最小 OSS 客户端接口,便于测试注入 mock。 */
export interface OssClient {
  put(objectKey: string, localPath: string): Promise<{ res: { status: number } }>;
}

export interface OssUploadOptions {
  region: string;
  bucket: string;
  accessKeyId: string;
  accessKeySecret: string;
  /** 对象前缀,如 "my-app/20260715123456"。 */
  objectPrefix: string;
  /** 本地产物目录,如 ./dist。 */
  distDir: string;
}

export interface UploadResult {
  ok: number;
  fail: number;
}

/** 规整前缀后与 key 拼接,前缀首尾斜杠会被去掉。 */
export function withPrefix(prefix: string, key: string): string {
  const normalized = prefix.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!normalized) return key;
  return `${normalized}/${key}`;
}

/** 递归遍历目录,返回 { localPath, key } 列表,key 为相对 distDir 的路径。 */
export function walkDir(dir: string, base = ""): { localPath: string; key: string }[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: { localPath: string; key: string }[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const key = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...walkDir(fullPath, key));
    } else {
      files.push({ localPath: fullPath, key });
    }
  }
  return files;
}

/**
 * 将 distDir 下所有文件上传到 OSS 的 `${objectPrefix}/` 下。
 * 全量并发(与 CI scripts/deploy-oss.mjs 行为一致),有失败则 fail 计数。
 * 可传入 client 以注入 mock;不传则用真实 ali-oss 客户端。
 */
export async function uploadDist(
  options: OssUploadOptions,
  client?: OssClient,
): Promise<UploadResult> {
  const oss = client ?? createClient(options);
  const files = walkDir(options.distDir);
  console.log(`[publish] Found ${files.length} files to upload`);

  const results = await Promise.all(
    files.map(({ localPath, key }) => {
      const objectKey = withPrefix(options.objectPrefix, key);
      return oss
        .put(objectKey, localPath)
        .then((res) => ({ key: objectKey, ok: res.res.status === 200 }))
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`[publish] ERROR ${objectKey}: ${message}`);
          return { key: objectKey, ok: false };
        });
    }),
  );

  for (const r of results.filter((r) => r.ok)) {
    console.log(`[publish] ok ${r.key}`);
  }

  const ok = results.filter((r) => r.ok).length;
  const fail = results.filter((r) => !r.ok).length;
  console.log(`[publish] Done: ${ok} succeeded, ${fail} failed`);
  return { ok, fail };
}

function createClient(options: OssUploadOptions): OssClient {
  return new OSS({
    region: options.region,
    accessKeyId: options.accessKeyId,
    accessKeySecret: options.accessKeySecret,
    bucket: options.bucket,
  }) as unknown as OssClient;
}
