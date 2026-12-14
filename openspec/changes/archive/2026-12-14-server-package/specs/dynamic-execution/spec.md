# Spec Delta

## MODIFIED Requirements

### Requirement: 产物获取路径约定

产物存储的路径约定为：路由清单在 `{存储根}/{appName}/{version}/server/manifest.json`，路由模块在 `{存储根}/{appName}/{version}/server/{file}`。网关支持两种存储：配置了对象存储基址（OSS_BASE_URL）时经 HTTP 拉取，否则从本地目录（LOCAL_DEV_DIR）读取；两者必配其一。路由清单存在但引用的模块文件缺失时视为部署不一致，返回 `code: 500`；路由清单不存在视为该版本无产物，返回 `code: 404` 并做短暂负缓存，相同「应用 + 版本」在负缓存有效期内不再回源。存储拒绝访问（如对象存储返回 403，常见于签名 URL 过期或权限变更）不属于「产物不存在」：返回 `code: 500`，**不进入负缓存**，日志中的错误信息需提示是访问被拒（权限/签名）而非产物缺失，避免误导排障和回源风暴。

#### Scenario: 从对象存储拉取产物

- **WHEN** 配置了 OSS_BASE_URL，收到 `/api/app-x/v1/hello` 且 OSS 上存在对应产物
- **THEN** 网关从 `{OSS_BASE_URL}/app-x/v1/server/` 拉取 manifest 与 `hello.js` 并执行

#### Scenario: 本地目录开发模式

- **WHEN** 未配置 OSS_BASE_URL，LOCAL_DEV_DIR 指向本地产物目录
- **THEN** manifest 与模块从该目录读取，行为与远端一致

#### Scenario: 清单缺失 404 并负缓存

- **WHEN** 请求的「应用 + 版本」在存储中没有 manifest.json
- **THEN** 返回 `code: 404`；负缓存有效期内对同一「应用 + 版本」的重复请求不再发起回源

#### Scenario: 模块缺失返回 500

- **WHEN** manifest 命中路由，但引用的 `.js` 文件在存储中不存在
- **THEN** 返回 `code: 500`（部署不一致需要人排查，与无产物区分开）

#### Scenario: 存储拒绝访问返回 500 且不进负缓存

- **WHEN** 对象存储对 manifest 或模块请求返回 403（签名过期、权限变更等）
- **THEN** 返回 `code: 500`，该「应用 + 版本」不进入负缓存（后续请求仍会回源，权限恢复后自动痊愈），日志错误信息提示访问被拒而非产物缺失
