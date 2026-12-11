import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from './routers.guard';
import {
  DeployAppDto,
  GetAppDto,
  RemoveAppDto,
  RollbackAppDto,
  RoutersDocumentDto,
  UpdateAppDto,
} from './routers.dto';
import { RoutersService } from './routers.service';

/**
 * 发布控制面：管理应用接入配置。
 * 路径、出入参和响应格式沿用旧的 /routers/*，调用方不用改。
 * 整个控制器都要带管理令牌。
 */
@Controller('routers')
@UseGuards(AdminGuard)
export class RoutersController {
  constructor(private readonly routersService: RoutersService) {}

  /** 读取整份应用接入配置 */
  @Get('document/read')
  getDocument() {
    return this.routersService.getDocument();
  }

  /** 用请求体整份覆盖，传入的顺序就是保存的顺序 */
  @Post('document/replace')
  replaceDocument(@Body() body: RoutersDocumentDto) {
    return this.routersService.replaceDocument(body);
  }

  /** 按 id 查询单个 app（id 在请求体里，没有路径变量） */
  @Post('app/get')
  getApp(@Body() body: GetAppDto) {
    return this.routersService.getApp(body.id);
  }

  /** 发布：没有这个 id 则新建 app，有则追加新版本 */
  @Post('app/deploy')
  deployApp(@Body() body: DeployAppDto) {
    return this.routersService.deploy(body);
  }

  /** 局部更新 */
  @Post('app/update')
  updateApp(@Body() body: UpdateAppDto) {
    const { id, ...patch } = body;
    return this.routersService.update(id, patch);
  }

  /** 删除 app，连同它的发布历史 */
  @Post('app/remove')
  async removeApp(@Body() body: RemoveAppDto) {
    await this.routersService.remove(body.id);
    return { ok: true };
  }

  /** 回滚到发布历史里的某个版本 */
  @Post('app/rollback')
  rollback(@Body() body: RollbackAppDto) {
    return this.routersService.rollback(body.id, body.version);
  }
}
