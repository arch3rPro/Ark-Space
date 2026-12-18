# Web 路由第一批

## 验证起点

2026-12-18，独立工作树 `/root/orca/workspaces/Ark-Space/web-routing-batch1`，分支 `arch3rPro/web-routing-batch1`。HEAD 与 `refactor/remove-usegpt` 同为 `3ae588cd53553d6a72644850c92736d92be6571b`，初始工作区干净。Node v24.22.2 满足 >=22.19.0，npm 12.2.2，协调者离线提供依赖。使用 `env -i`，临时 HOME、ARKSPACE_HOME、TMPDIR，仅系统 PATH、C.UTF-8、npm 离线且关闭审计和更新提示。测试仅用合成凭据、临时文件、模拟时钟、桩和回环服务。

生产代码修改前运行下列命令。

- `npm test -- tests/web-search.test.ts tests/web-fetch.test.ts tests/key-pool.test.ts tests/config.test.ts tests/searxng-pool.test.ts tests/abortable-wait.test.ts` 重建 dist 后 6 文件 44 项通过。
- 添加复现用例，复用同一构建，`npm run test:watch -- --run tests/web-routing.test.ts tests/key-pool.test.ts tests/mcp.test.ts` 共 33 项，14 项失败，19 项通过。CLI 与 MCP 分别断言同一冷却状态。
- 显式检查异常消息后单跑 `npm run test:watch -- --run tests/key-pool.test.ts`，8 项失败，9 项通过，额外确认缺失和手动禁用的提示完全相同。

## 契约和范围

仅处理 [01](issues/01-order.md)、[02](issues/02-pool-errors.md)、[03](issues/03-deadline.md)、[04](issues/04-late-success.md)、[05](issues/05-auth-fallback.md)、[10](issues/10-rotation.md)。配置和状态用严格 v1 可选字段，协议沿用现有请求、错误种类、消息、重试标志和真实 attempts。只对自动 web.search 和远程 web.fetch 分配 Provider 起点和尝试预算。显式 Provider 固定，local 单独授权，SearXNG 专属参数、实例、CIDR 与顺序授权适用 ADR 0013、0014。Nitter 和 WeKnora 走独立连接。

已核对共享执行器调用方 search、fetch、map、crawl、extract、related、code.context、research.run。密钥选择与结果写入还涉及 browser、monitor、site-monitor，Setup 单密钥诊断也写入结果。沿用资源原密钥、取消与清理证据、safeToRetry、提交不确定时停止的约束。按 ADR 0009、0027 保留引用隔离与 checked 时间。先定向验证，再按要求运行 `npm run check` 覆盖共享选择、健康和回退的全部调用方。
