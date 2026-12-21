import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createUploadService, toReadUrl, UploadService } from './upload.service';
import type { UrlSigner } from './upload.types';

const NOW = new Date('2026-12-18T08:00:00.000Z');
const BASE_URL = 'https://example.oss-cn-beijing.aliyuncs.com';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** 记录调用参数的假签名器 */
const createSigner = () => {
  const calls: { key: string; contentType: string; expiresInSeconds: number }[] = [];
  const signer: UrlSigner = {
    signPut(key, contentType, expiresInSeconds) {
      calls.push({ key, contentType, expiresInSeconds });
      return {
        url: `https://test-bucket.oss-cn-beijing.aliyuncs.com/${key}?Expires=1`,
        expiresAt: new Date(NOW.getTime() + expiresInSeconds * 1000),
      };
    },
  };
  return { signer, calls };
};

/** 已配置对象存储的服务，时间固定在 NOW */
const createService = (publicBaseUrl = BASE_URL, ttlSeconds = 600) => {
  const { signer, calls } = createSigner();
  const service = new UploadService({ publicBaseUrl, ttlSeconds }, signer, () => NOW);
  return { service, calls };
};

describe('UploadService 的对象路径', () => {
  it('没传分组时放在 common 下，扩展名由类型决定', () => {
    const { service } = createService();
    const { key } = service.createTicket({ contentType: 'image/png' });
    expect(key).toMatch(new RegExp(`^u/common/2026/12/${UUID}\\.png$`));
  });

  it('分组取自请求', () => {
    const { service } = createService();
    const { key } = service.createTicket({ scope: 'app-checkin', contentType: 'application/pdf' });
    expect(key).toMatch(new RegExp(`^u/app-checkin/2026/12/${UUID}\\.pdf$`));
  });

  it('分组是空白时当作没传', () => {
    const { service } = createService();
    const { key } = service.createTicket({ scope: '   ', contentType: 'image/png' });
    expect(key).toMatch(/^u\/common\//);
  });

  it.each(['../app', 'App Checkin', '-app', '_app', 'app/checkin', 'a'.repeat(33)])(
    '非法分组「%s」被拒绝，不签发',
    (scope) => {
      const { service, calls } = createService();
      expect(() => service.createTicket({ scope, contentType: 'image/png' })).toThrow(BadRequestException);
      expect(calls).toHaveLength(0);
    },
  );

  it('连续两次申请得到不同的路径', () => {
    const { service } = createService();
    const first = service.createTicket({ contentType: 'image/png' }).key;
    const second = service.createTicket({ contentType: 'image/png' }).key;
    expect(first).not.toBe(second);
  });
});

describe('UploadService 的类型白名单', () => {
  it.each([
    ['image/jpeg', 'jpg'],
    ['application/pdf', 'pdf'],
    ['video/mp4', 'mp4'],
  ])('白名单内的 %s 可以上传，扩展名是 .%s', (contentType, ext) => {
    const { service } = createService();
    expect(service.createTicket({ contentType }).key).toMatch(new RegExp(`${UUID}\\.${ext}$`));
  });

  it.each(['image/svg+xml', 'text/html', 'IMAGE/PNG', 'image/png; charset=utf-8', ''])(
    '白名单外的「%s」被拒绝，提示里列出允许的类型',
    (contentType) => {
      const { service, calls } = createService();
      expect(() => service.createTicket({ contentType })).toThrow('不支持的文件类型');
      expect(() => service.createTicket({ contentType })).toThrow('image/png');
      expect(calls).toHaveLength(0);
    },
  );
});

describe('UploadService 的凭证', () => {
  it('签名时带上对象路径、类型和有效期，失效时间用签名返回的那个', () => {
    const { service, calls } = createService(BASE_URL, 120);
    const ticket = service.createTicket({ contentType: 'image/png' });

    expect(calls).toEqual([{ key: ticket.key, contentType: 'image/png', expiresInSeconds: 120 }]);
    expect(ticket.putUrl).toBe(`https://test-bucket.oss-cn-beijing.aliyuncs.com/${ticket.key}?Expires=1`);
    expect(ticket.readUrl).toBe(`${BASE_URL}/${ticket.key}`);
    expect(ticket.expiresAt).toBe(new Date(NOW.getTime() + 120_000).toISOString());
  });

  it('读取地址由公开基址和对象路径拼成，基址末尾的斜杠不重复', () => {
    expect(toReadUrl(BASE_URL, 'u/common/2026/12/abc.png')).toBe(
      'https://example.oss-cn-beijing.aliyuncs.com/u/common/2026/12/abc.png',
    );
    expect(toReadUrl(`${BASE_URL}///`, 'u/common/2026/12/abc.png')).toBe(
      'https://example.oss-cn-beijing.aliyuncs.com/u/common/2026/12/abc.png',
    );
  });

  it('没配公开基址时，读取地址用上传地址的主机名（桶的默认域名）', () => {
    const { signer } = createSigner();
    const service = new UploadService({ publicBaseUrl: null, ttlSeconds: 600 }, signer, () => NOW);
    const { key, putUrl, readUrl } = service.createTicket({ contentType: 'image/png' });
    expect(new URL(putUrl).origin).toBe('https://test-bucket.oss-cn-beijing.aliyuncs.com');
    expect(readUrl).toBe(`https://test-bucket.oss-cn-beijing.aliyuncs.com/${key}`);
  });

  it('对象存储没配置时返回 503，不会走到签名', () => {
    const { signer, calls } = createSigner();
    const service = new UploadService(null, signer);
    expect(() => service.createTicket({ contentType: 'image/png' })).toThrow(ServiceUnavailableException);
    expect(() => service.createTicket({ contentType: 'image/png' })).toThrow('上传服务未配置');
    expect(calls).toHaveLength(0);
  });
});

describe('createUploadService', () => {
  it('环境里没有对象存储配置时服务照常创建，申请时返回 503', async () => {
    const service = await createUploadService({ UPLOAD_URL_TTL_SECONDS: 600 });
    expect(() => service.createTicket({ contentType: 'image/png' })).toThrow(ServiceUnavailableException);
  });

  it('密钥配置齐全时用真实的 SDK 签名；没配 UPLOAD_OSS_BASE_URL 时读取地址和上传地址同一个主机', async () => {
    const service = await createUploadService({
      UPLOAD_URL_TTL_SECONDS: 300,
      OSS_REGION: 'oss-cn-beijing',
      OSS_BUCKET: 'lf-app-oss',
      OSS_ACCESS_KEYID: 'test-ak',
      OSS_ACCESS_KEYSECRET: 'test-sk',
    });

    const ticket = service.createTicket({ contentType: 'image/png' });
    expect(ticket.putUrl).toMatch(
      /^https:\/\/lf-app-oss\.oss-cn-beijing\.aliyuncs\.com\/u\/common\/\d{4}\/\d{2}\/[0-9a-f-]+\.png\?OSSAccessKeyId=test-ak&Expires=\d+&Signature=[\w%/+=]+$/,
    );
    expect(new URL(ticket.readUrl).origin).toBe(new URL(ticket.putUrl).origin);
    expect(ticket.readUrl).toBe(`https://lf-app-oss.oss-cn-beijing.aliyuncs.com/${ticket.key}`);
  });

  it('只配了 UPLOAD_OSS_BASE_URL（比如 CDN 域名）时密钥仍然不算配置，上传关闭', async () => {
    const service = await createUploadService({
      UPLOAD_URL_TTL_SECONDS: 600,
      UPLOAD_OSS_BASE_URL: 'https://cdn.example.com',
    });
    expect(() => service.createTicket({ contentType: 'image/png' })).toThrow(ServiceUnavailableException);
  });

  it('密钥齐全且配了 UPLOAD_OSS_BASE_URL 时，读取地址用它（上传地址不受影响）', async () => {
    const service = await createUploadService({
      UPLOAD_URL_TTL_SECONDS: 600,
      OSS_REGION: 'oss-cn-beijing',
      OSS_BUCKET: 'lf-app-oss',
      OSS_ACCESS_KEYID: 'test-ak',
      OSS_ACCESS_KEYSECRET: 'test-sk',
      UPLOAD_OSS_BASE_URL: 'https://cdn.example.com/',
    });
    const ticket = service.createTicket({ contentType: 'image/png' });
    expect(ticket.putUrl).toMatch(/^https:\/\/lf-app-oss\.oss-cn-beijing\.aliyuncs\.com\//);
    expect(ticket.readUrl).toBe(`https://cdn.example.com/${ticket.key}`);
  });
});
