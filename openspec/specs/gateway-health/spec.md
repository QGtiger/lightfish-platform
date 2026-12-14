# gateway-health Specification

## Purpose

定义后端网关的存活与就绪探针行为，供容器健康检查、编排系统和人工排障使用。约定与 frontend-gateway 的健康端点保持一致，运维不需要为两个网关记两套语义。

## Requirements

### Requirement: 存活探针

`GET /health/live` 在进程正常运行时返回 200 与 `status: ok`，不依赖数据库等外部组件。

#### Scenario: 进程存活即成功

- **WHEN** 网关进程正常运行，请求 `/health/live`
- **THEN** 返回 200，`status` 为 `ok`，附进程运行时长

### Requirement: 就绪探针

`GET /health/ready` 只有在数据库可连通、应用接入配置（注册表）完成首次加载后才返回 200 与 `status: ok`；任一条件不满足返回 503 与 `status: error`。`GET /health` 汇总存活与就绪，不就绪时返回 503。

#### Scenario: 数据库不可用时未就绪

- **WHEN** 数据库连接失败，请求 `/health/ready`
- **THEN** 返回 503，`status` 为 `error`

#### Scenario: 就绪后恢复 200

- **WHEN** 数据库恢复连通且注册表完成加载，请求 `/health/ready`
- **THEN** 返回 200，`status` 为 `ok`

#### Scenario: 汇总端点反映未就绪状态

- **WHEN** 就绪条件不满足，请求 `/health`
- **THEN** 返回 503，响应中 live 为 ok、ready 为 error
