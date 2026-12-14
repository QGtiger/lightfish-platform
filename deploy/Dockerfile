# 前端网关的镜像。构建上下文是仓库根目录，平时用 docker compose 构建即可。
#
# 两个构建参数只在网络不通时才需要改：
#   BASE_IMAGE    基础镜像，默认从 Docker Hub 拉
#   NPM_REGISTRY  下载 pnpm 和依赖包用的 npm 源，默认是官方源
# 用 compose 构建时在 .env 里设置这两个值即可（见 .env.example 末尾）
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
COPY packages/registry/package.json packages/registry/
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/frontend-gateway/node_modules ./apps/frontend-gateway/node_modules
COPY --from=deps /app/packages/registry/node_modules ./packages/registry/node_modules
COPY . .
# 先构建共享包：frontend-gateway 引用的是它的构建产物
RUN pnpm --filter @lightfish/platform-registry build && pnpm --filter frontend-gateway build

# 只装生产依赖，运行用
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/frontend-gateway/package.json apps/frontend-gateway/
COPY packages/registry/package.json packages/registry/
RUN pnpm install --frozen-lockfile --prod

# 运行阶段只带生产依赖和构建产物，用镜像自带的非 root 用户运行
FROM ${BASE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/frontend-gateway/node_modules ./apps/frontend-gateway/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/registry/node_modules ./packages/registry/node_modules
COPY --from=build --chown=node:node /app/apps/frontend-gateway/dist ./apps/frontend-gateway/dist
COPY --from=build --chown=node:node /app/packages/registry/dist ./packages/registry/dist
COPY --chown=node:node apps/frontend-gateway/package.json ./apps/frontend-gateway/
COPY --chown=node:node packages/registry/package.json ./packages/registry/
USER node
WORKDIR /app/apps/frontend-gateway
EXPOSE 3000
CMD ["node", "dist/main.js"]
