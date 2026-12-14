# 两个网关共用的镜像：构建参数 APP 选择把哪个应用放进运行阶段。
# 构建上下文是仓库根目录，平时用 docker compose 构建即可。
#
# 构建参数：
#   APP          运行阶段打包的应用：frontend-gateway（默认）或 backend-gateway
#   APP_PORT     该应用监听的容器端口：frontend-gateway 3000，backend-gateway 3001
#   BASE_IMAGE   基础镜像，默认从 Docker Hub 拉（网络不通时才需要改）
#   NPM_REGISTRY 下载 pnpm 和依赖包用的 npm 源，默认是官方源（网络不通时才需要改）
ARG BASE_IMAGE=node:24-alpine

# 公共部分：pnpm 的版本取自 package.json 的 packageManager 字段，由 corepack 负责下载
FROM ${BASE_IMAGE} AS base
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    COREPACK_NPM_REGISTRY=${NPM_REGISTRY} \
    npm_config_registry=${NPM_REGISTRY}
WORKDIR /app
RUN corepack enable

# 装全部依赖（含开发依赖），构建用。只拷贝依赖清单，改代码时这一层可以复用
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/frontend-gateway/package.json apps/frontend-gateway/
COPY apps/backend-gateway/package.json apps/backend-gateway/
COPY packages/registry/package.json packages/registry/
COPY packages/server-shared/package.json packages/server-shared/
COPY packages/server/package.json packages/server/
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/frontend-gateway/node_modules ./apps/frontend-gateway/node_modules
COPY --from=deps /app/apps/backend-gateway/node_modules ./apps/backend-gateway/node_modules
COPY --from=deps /app/packages/registry/node_modules ./packages/registry/node_modules
COPY --from=deps /app/packages/server-shared/node_modules ./packages/server-shared/node_modules
COPY --from=deps /app/packages/server/node_modules ./packages/server/node_modules
COPY . .
# 先构建共享包：两个网关引用的都是它们的构建产物
RUN pnpm --filter @lightfish/platform-registry build \
    && pnpm --filter @lightfish/server-shared build \
    && pnpm --filter frontend-gateway build \
    && pnpm --filter backend-gateway build

# 只装两个网关的生产依赖（沿依赖图收 packages/registry、server-shared；不装工具链 packages/server）
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/frontend-gateway/package.json apps/frontend-gateway/
COPY apps/backend-gateway/package.json apps/backend-gateway/
COPY packages/registry/package.json packages/registry/
COPY packages/server-shared/package.json packages/server-shared/
COPY packages/server/package.json packages/server/
RUN pnpm install --prod --frozen-lockfile --filter frontend-gateway... --filter backend-gateway...

# 运行阶段按 APP 只带一个应用的生产依赖和构建产物，用镜像自带的非 root 用户运行
FROM ${BASE_IMAGE} AS runtime
ARG APP=frontend-gateway
ARG APP_PORT=3000
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/${APP}/node_modules ./apps/${APP}/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/registry/node_modules ./packages/registry/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/server-shared/node_modules ./packages/server-shared/node_modules
COPY --from=build --chown=node:node /app/apps/${APP}/dist ./apps/${APP}/dist
COPY --from=build --chown=node:node /app/packages/registry/dist ./packages/registry/dist
COPY --from=build --chown=node:node /app/packages/server-shared/dist ./packages/server-shared/dist
COPY --chown=node:node apps/${APP}/package.json ./apps/${APP}/
COPY --chown=node:node packages/registry/package.json ./packages/registry/
COPY --chown=node:node packages/server-shared/package.json ./packages/server-shared/
USER node
WORKDIR /app/apps/${APP}
EXPOSE ${APP_PORT}
# 两个应用的入口都是 dist/main.js
CMD ["node", "dist/main.js"]
