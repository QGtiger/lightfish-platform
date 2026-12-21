import OSS from 'ali-oss';
import http from 'node:http';
import https from 'node:https';
import { createOssUrlSigner, createUrlSignerWith } from './oss-signer';

const OPTIONS = {
  region: 'oss-cn-beijing',
  bucket: 'test-bucket',
  accessKeyId: 'test-ak',
  accessKeySecret: 'test-sk',
};

const KEY = 'u/common/2026/12/abc.png';

describe('createUrlSignerWith', () => {
  it('按 PUT、有效期、Content-Type 调用客户端签名，失效时间取自地址里的 Expires', () => {
    const signatureUrl = vi.fn(
      () => 'https://test-bucket.oss-cn-beijing.aliyuncs.com/u/common/2026/12/abc.png?Expires=1797583046',
    );
    const signer = createUrlSignerWith({ signatureUrl });

    const ticket = signer.signPut(KEY, 'image/png', 600);

    expect(signatureUrl).toHaveBeenCalledWith(KEY, {
      method: 'PUT',
      expires: 600,
      'Content-Type': 'image/png',
    });
    expect(ticket.url).toContain('Expires=1797583046');
    expect(ticket.expiresAt).toEqual(new Date(1797583046 * 1000));
  });

  it('地址里没有有效的 Expires 时报错，不返回对不上的失效时间', () => {
    const signer = createUrlSignerWith({ signatureUrl: () => 'https://test-bucket.oss-cn-beijing.aliyuncs.com/x.png' });
    expect(() => signer.signPut(KEY, 'image/png', 600)).toThrow('Expires');
  });
});

describe('createOssUrlSigner', () => {
  it('用真实客户端加假密钥签名：https 地址、带对象路径和签名参数，全程不发网络请求', async () => {
    const request = vi.spyOn(http, 'request');
    const requestSecure = vi.spyOn(https, 'request');
    const signer = await createOssUrlSigner(OPTIONS);

    const before = Math.floor(Date.now() / 1000);
    const { url, expiresAt } = signer.signPut(KEY, 'image/png', 600);
    const after = Math.floor(Date.now() / 1000);

    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      'https://test-bucket.oss-cn-beijing.aliyuncs.com/u/common/2026/12/abc.png',
    );
    expect(parsed.searchParams.get('OSSAccessKeyId')).toBe('test-ak');
    expect(parsed.searchParams.get('Signature')).toBeTruthy();
    // SDK 把当前时间四舍五入到秒，有效期可能比「现在 + 600」多 1 秒
    const expires = Number(parsed.searchParams.get('Expires'));
    expect(expires).toBeGreaterThanOrEqual(before + 600);
    expect(expires).toBeLessThanOrEqual(after + 601);
    expect(expiresAt.toISOString()).toBe(new Date(expires * 1000).toISOString());

    expect(request).not.toHaveBeenCalled();
    expect(requestSecure).not.toHaveBeenCalled();
  });

  it('Content-Type 签在地址里：类型不同，地址就不同', async () => {
    const signer = await createOssUrlSigner(OPTIONS);
    const asPng = signer.signPut(KEY, 'image/png', 600).url;
    const asJpeg = signer.signPut(KEY, 'image/jpeg', 600).url;
    expect(asPng).not.toBe(asJpeg);
  });
});
