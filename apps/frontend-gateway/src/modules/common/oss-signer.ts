import type OSS from 'ali-oss';
import type { UrlSigner } from './upload.types';

/** 签名用到的最小客户端接口，测试可以注入假实现 */
export type SigningClient = Pick<OSS, 'signatureUrl'>;

export interface OssSignerOptions {
  region: string;
  bucket: string;
  accessKeyId: string;
  accessKeySecret: string;
}

/** 用一个已有的客户端签发 PUT 地址：方法、有效期、Content-Type 都签进地址里 */
export function createUrlSignerWith(client: SigningClient): UrlSigner {
  return {
    signPut(key, contentType, expiresInSeconds) {
      const url = client.signatureUrl(key, {
        method: 'PUT',
        expires: expiresInSeconds,
        'Content-Type': contentType,
      });
      // 失效时间取地址里的 Expires：SDK 按自己的方式取当前时间（四舍五入到秒），
      // 我们另算一遍会差一秒，调用方就会拿着对不上的 expiresAt
      const expires = Number(new URL(url).searchParams.get('Expires'));
      if (!Number.isFinite(expires) || expires <= 0) {
        throw new Error(`签名地址里没有有效的 Expires: ${url}`);
      }
      return { url, expiresAt: new Date(expires * 1000) };
    },
  };
}

/**
 * 创建 ali-oss 客户端再签发。只在配置了对象存储时才被调用：
 * 没配置的部署不会加载这个 SDK，升级镜像后行为和以前一致
 */
export async function createOssUrlSigner(options: OssSignerOptions): Promise<UrlSigner> {
  // secure: true → 地址是 https
  const { default: OSS } = await import('ali-oss');
  return createUrlSignerWith(new OSS({ ...options, secure: true }));
}
