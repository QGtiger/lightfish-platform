import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  ValidateNested,
} from 'class-validator';

export class RouterPublishRecordDto {
  /** 兼容 JSON 里存成字符串的旧版本号 */
  @Type(() => Number)
  @IsInt()
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;

  @IsString()
  @IsNotEmpty()
  ossIndexUrl: string;

  @IsString()
  @IsNotEmpty()
  publishedAt: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class RouterAppEntryDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsOptional()
  @IsString()
  domain?: string;

  @IsOptional()
  @IsString()
  path?: string;

  @IsBoolean()
  enable: boolean;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;

  @Type(() => Number)
  @IsInt()
  @Max(Number.MAX_SAFE_INTEGER)
  currentVersion: number;

  @IsString()
  @IsNotEmpty()
  ossIndexUrl: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RouterPublishRecordDto)
  publishList: RouterPublishRecordDto[];
}

/** POST /routers/document/replace：整份覆盖 */
export class RoutersDocumentDto {
  @IsString()
  @IsNotEmpty()
  version: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RouterAppEntryDto)
  apps: RouterAppEntryDto[];
}

/** POST /routers/app/get */
export class GetAppDto {
  @IsString()
  @IsNotEmpty()
  id: string;
}

/**
 * POST /routers/app/deploy：没有这个 id 则新建 app，有则追加一个版本。
 * domain、path、enable、config 只在新建时生效。
 */
export class DeployAppDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @Type(() => Number)
  @IsInt()
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;

  @IsString()
  @IsNotEmpty()
  ossIndexUrl: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  domain?: string;

  @IsOptional()
  @IsString()
  path?: string;

  @IsOptional()
  @IsBoolean()
  enable?: boolean;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

/** POST /routers/app/update：id 和要改的字段都在请求体里，没传的字段不动 */
export class UpdateAppDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsOptional()
  @IsString()
  domain?: string;

  @IsOptional()
  @IsString()
  path?: string;

  @IsOptional()
  @IsBoolean()
  enable?: boolean;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;
}

/** POST /routers/app/remove */
export class RemoveAppDto {
  @IsString()
  @IsNotEmpty()
  id: string;
}

/** POST /routers/app/rollback */
export class RollbackAppDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @Type(() => Number)
  @IsInt()
  @Max(Number.MAX_SAFE_INTEGER)
  version: number;
}
