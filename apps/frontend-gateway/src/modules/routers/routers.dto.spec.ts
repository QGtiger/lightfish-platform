import { BadRequestException } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { DeployAppDto, RouterAppEntryDto, RollbackAppDto, RoutersDocumentDto } from './routers.dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true });

/** 走一遍全局管道的处理：metatype 传 DTO 类，type 传 body */
const transform = (metatype: new () => unknown, value: unknown) =>
  pipe.transform(value, { metatype, type: 'body' } as never);

describe('DeployAppDto', () => {
  it('合法输入通过，并转成 DTO 实例', async () => {
    const body = await transform(DeployAppDto, {
      id: 'demo',
      version: 20261211000001,
      ossIndexUrl: 'https://x/index.html',
    });
    expect(body).toBeInstanceOf(DeployAppDto);
    expect(body.version).toBe(20261211000001);
    expect(body.note).toBeUndefined();
  });

  it('版本号是字符串时自动转成数字（兼容旧数据）', async () => {
    const body = await transform(DeployAppDto, {
      id: 'demo',
      version: '20261211000001',
      ossIndexUrl: 'https://x/index.html',
    });
    expect(typeof body.version).toBe('number');
  });

  it('版本号超出的范围会被拒绝', async () => {
    await expect(
      transform(DeployAppDto, { id: 'demo', version: 12345678901234567890, ossIndexUrl: 'https://x' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('没声明的字段会被丢掉', async () => {
    const body = await transform(DeployAppDto, {
      id: 'demo',
      version: 1,
      ossIndexUrl: 'https://x',
      currentVersion: 999,
    });
    expect(body).not.toHaveProperty('currentVersion');
  });

  it('缺字段时报出具体是哪些字段', async () => {
    const error: unknown = await transform(DeployAppDto, { id: 'demo' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    // 具体的字段名在响应明细里，CommonFilter 会把它们拼成一句话返回给调用方
    const detail = (error as BadRequestException).getResponse() as { message: string[] };
    expect(detail.message.join(', ')).toMatch(/version.+ossIndexUrl|ossIndexUrl.+version/s);
  });
});

describe('RoutersDocumentDto', () => {
  const entry = {
    id: 'demo',
    enable: true,
    currentVersion: 2,
    ossIndexUrl: 'https://x/2/index.html',
    publishList: [{ version: 2, ossIndexUrl: 'https://x/2/index.html', publishedAt: '2026-12-11T00:00:00.000Z' }],
  };

  it('嵌套的 app 和发布记录会被转成 DTO 实例', async () => {
    const body = await transform(RoutersDocumentDto, { version: '1', apps: [entry] });
    expect(body.apps[0]).toBeInstanceOf(RouterAppEntryDto);
    expect(body.apps[0].publishList[0].version).toBe(2);
  });

  it('嵌套里的问题也会被拦下', async () => {
    const broken = { ...entry, publishList: [{ version: 'x', ossIndexUrl: 'https://x', publishedAt: 't' }] };
    await expect(transform(RoutersDocumentDto, { version: '1', apps: [broken] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('enable 是必填的', async () => {
    const { enable: _enable, ...withoutEnable } = entry;
    await expect(transform(RoutersDocumentDto, { version: '1', apps: [withoutEnable] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('RollbackAppDto', () => {
  it('id 和 version 都要有', async () => {
    await expect(transform(RollbackAppDto, { id: 'demo' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(transform(RollbackAppDto, { id: 'demo', version: 3 })).resolves.toBeInstanceOf(RollbackAppDto);
  });
});
