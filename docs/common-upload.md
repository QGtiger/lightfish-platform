# 通用上传接口接入指南

> 适用对象：受信的工具与后台页面（令牌由人或私有配置持有）。
> 维护方：lightfish 平台。接口生产地址：`https://admin.lightfish.top`

## 一句话说明

你先调接口申请一张「上传凭证」，拿到 `putUrl` 后把文件**直接**传到对象存储（文件内容不经过平台网关），传完用 `readUrl` 这个永久直链访问。全程两步：

```
 你的应用                        admin.lightfish.top              对象存储
    |  1. POST /common/upload         |                            |
    |  ---------------------------->  |  校验令牌，签发凭证          |
    |  <----------------------------  |  { key, putUrl, readUrl }   |
    |                                                              |
    |  2. PUT putUrl（文件内容）       —— 不经过平台，直连 ——>       |
    |  3. GET readUrl（永久直链）      ————————————————————>        |
```

## 鉴权

所有请求带请求头：

```
Authorization: Bearer <UPLOAD_TOKEN>
```

- `UPLOAD_TOKEN` 向平台管理员索取，是**上传专用令牌**：只能调 `/common/*`，调不了发布管理等其他接口。
- **不要**把它提交进代码仓库、写进打包产物、或放在任何终端用户能看到的页面里。后台页面的正确用法是让使用者手动输入一次（存在 localStorage 也好过打进 bundle）。

## 第一步：申请上传凭证

```
POST https://admin.lightfish.top/common/upload
Content-Type: application/json
Authorization: Bearer <UPLOAD_TOKEN>

{ "contentType": "image/png", "scope": "my-app" }
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `contentType` | 是 | 文件的 MIME 类型，必须与下方白名单**完全一致**（区分大小写，不带参数） |
| `scope` | 否 | 分组目录，只用于归档整理。小写字母、数字、`-`、`_`，字母或数字开头，最长 32。不传默认 `common` |

**类型白名单**（svg / html 因可内嵌脚本，故意不允许）：

```
image/png  image/jpeg  image/gif  image/webp  image/avif  image/bmp
image/x-icon  image/vnd.microsoft.icon
application/pdf  text/plain  application/json
audio/mpeg  audio/mp3  audio/wav  audio/x-wav  audio/ogg
video/mp4  video/webm
```

成功返回（HTTP 200）：

```json
{
  "success": true,
  "code": 200,
  "data": {
    "key": "u/my-app/2026/12/3f6d9c2e-5b1a-4c8d-9e7f-0a1b2c3d4e5f.png",
    "putUrl": "https://lf-app-oss.oss-cn-beijing.aliyuncs.com/u/my-app/…?OSSAccessKeyId=…&Expires=…&Signature=…",
    "readUrl": "https://lf-app-oss.oss-cn-beijing.aliyuncs.com/u/my-app/….png",
    "expiresAt": "2026-12-21T08:10:00.000Z"
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `key` | 对象在桶里的路径，由平台生成（`u/{scope}/{年}/{月}/{uuid}.{扩展名}`），**你指定不了文件名** |
| `putUrl` | 上传地址：只能 `PUT`，**默认 10 分钟内有效**，且签名绑定了 `contentType` |
| `readUrl` | 读取直链：**永久有效**，可直接放 `<img src>` |
| `expiresAt` | `putUrl` 的失效时间（ISO 8601 UTC） |

## 第二步：直传文件

用 `PUT` 把文件体发给 `putUrl`，**`Content-Type` 请求头必须和第一步申请时的 `contentType` 一字不差**，否则对象存储直接拒绝。

前端 JavaScript：

```js
async function uploadFile(file, scope) {
  // 1. 申请凭证（TOKEN 如何保管见「鉴权」一节）
  const res = await fetch('https://admin.lightfish.top/common/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ contentType: file.type, scope }),
  }).then((r) => r.json());
  if (!res.success) throw new Error(res.message);

  const { key, putUrl, readUrl } = res.data;

  // 2. 直传（file 是 File 对象，file.type 就是它的 MIME 类型）
  const put = await fetch(putUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!put.ok) throw new Error(`上传失败：HTTP ${put.status}`);

  return { key, url: readUrl };
}

// 用法
const { url } = await uploadFile(fileInput.files[0], 'my-app');
```

curl 自测三连：

```bash
TOKEN=<你的上传令牌>

# 1. 申请
curl -s https://admin.lightfish.top/common/upload -X POST \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{ "contentType": "image/png", "scope": "my-app" }'

# 2. 把返回里的 putUrl 抄进来，传一个真实文件
curl -s -X PUT -H "Content-Type: image/png" --data-binary @a.png "<putUrl>"

# 3. 读回来
curl -sI "<readUrl>"     # HTTP 200 即打通
```

## 错误与排障

错误统一是 `{ success: false, code, message }`（HTTP 状态码恒为 200，看 `code`）：

| `code` | 原因 | 处理 |
| --- | --- | --- |
| 401 | 令牌缺失/错误 | 检查 `Authorization` 头；令牌找管理员重新领 |
| 400 | `contentType` 不在白名单、写法不规范（如 `IMAGE/PNG`、带 `; charset=`），或 `scope` 不合法 | 按提示修正 |
| 503 | 平台上传服务未配置（一般是环境没就绪） | 联系平台管理员 |

**对象存储侧的拒绝**（HTTP 403，发生在第二步直传时）：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `SignatureDoesNotMatch` | `Content-Type` 和申请时不一致；或对 `putUrl` 用了 `GET`/`DELETE` | 严格用申请时的类型 `PUT` |
| 过期（Expires 已过） | 凭证超时（默认 10 分钟） | 重新申请一张即可，`key` 会是新的 |

## 限制与须知

- **单文件大小没有硬限制**，但此接口只提供给受信调用方；不要把它暴露给终端用户。
- 文件名不保留：对象按 `u/{scope}/{年}/{月}/{uuid}.{扩展名}` 命名，原始文件名请存在你自己的业务数据里。
- `readUrl` 是公开直链：**任何拿到 URL 的人都能读**。不要上传敏感内容；需要私有访问找平台管理员另谈方案。
- 删除/列举没有开放接口，需要清理找平台管理员（桶内按 `scope` 分目录，方便批量处理）。
- 面向**终端用户**的上传（比如 App 的用户传头像）请不要直接用本接口——令牌会暴露。找平台管理员开通「应用侧鉴权 + 服务端代签」的通道。

## 平台侧信息（管理员备忘）

- 上传桶：`lf-app-oss`（oss-cn-beijing，公共读，已配跨域规则）。
- 签名密钥：专用 RAM 用户，只授 `acs:oss:*:*:lf-app-oss/u/*` 的 `oss:PutObject`。
- 令牌：服务器 `.env` 的 `UPLOAD_TOKEN`（生产）/ 本地根 `.env`（本地开发，另一把）。
- 有效期变量：`UPLOAD_URL_TTL_SECONDS`（默认 600）。
