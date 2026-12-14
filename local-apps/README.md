# 本地产物目录（后端网关 LOCAL_DEV_DIR 模式）

compose 把本目录映射到 backend-gateway 容器的 /app/local-apps。
目录结构（版本目录名 = URL 中解析出的版本号，或发布时注册的版本）：

    {appName}/{version}/server/manifest.json
    {appName}/{version}/server/*.js

用法示例：把某个 app 的构建产物摆进来后，在控制面注册同版本号即可测试：

    lightfish-server build（app 仓库内）
    cp -R dist/server ../lightfish-platform/local-apps/{appName}/{version}/

OSS_BASE_URL 与本模式互斥：要改用 OSS 拉取，在 .env 设置 OSS_BASE_URL，
并把 deploy/docker-compose.yml 里 backend 的 LOCAL_DEV_DIR 值清空。
