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

## 结果与复查

生产变更前先提交复现用例 `dcccbad`。密钥分类和并发保护见 `e2a4e66`，独立起点见 `4250d3d`，读取时限见 `9d5f993`，跨服务停用诊断和中止回调否决见 `8fe07d4`。各工单的 Answer 记录修复前后的实测与已经正确的行为。查看分支完整变更用 `git diff 3ae588cd53553d6a72644850c92736d92be6571b HEAD`。

在已有 config.json 顶层加入 `"webProviderStrategy": "round-robin"` 启用，删除该字段或设为 `"ordered"` 恢复默认。重启轮换时沿用已保存的位置。显式选择固定，自动轮换的每个新请求独立选起点。选定起点后即使取消也消费该次预留。新代码直接接受旧 v1 文件，旧版严格解析器无法识别新增配置和状态字段。错误沿用协议 v1 的 kind、message、retryable 和 attempts，等待时间以毫秒写入 message。详见[能力文档](../../docs/capabilities.md#automatic-web-reads)。

### 隔离验证

- `npm test -- tests/key-pool.test.ts tests/setup-management.test.ts tests/setup-key-tests.test.ts tests/mcp.test.ts tests/web-routing.test.ts tests/web-search.test.ts tests/web-fetch.test.ts tests/credentials.test.ts -t '^(?!.*(opt-in rotation|one provider turn|15s))'` 通过 93 项，阶段性跳过尚未实现的 4 项。
- `npm test -- tests/searxng.test.ts tests/web-routing.test.ts tests/config.test.ts tests/web-search.test.ts tests/web-fetch.test.ts -t '^(?!.*15s)'` 通过 69 项，阶段性跳过 2 项时限用例。
- `npm run typecheck` 通过。下列定向命令覆盖共享执行、权限、资源归属、研究及远程作业、协议与真实构建入口，共 29 文件 279 项通过。

```sh
npm test -- tests/web-search.test.ts tests/web-fetch.test.ts tests/key-pool.test.ts \
  tests/config.test.ts tests/searxng-pool.test.ts tests/abortable-wait.test.ts \
  tests/web-routing.test.ts tests/searxng.test.ts tests/cli-entry.test.ts \
  tests/cli-retrieval-entry.test.ts tests/cli-research-entry.test.ts tests/mcp.test.ts \
  tests/browser.test.ts tests/monitor.test.ts tests/site-monitor.test.ts \
  tests/resource-providers.test.ts tests/research.test.ts tests/research-providers.test.ts \
  tests/web-crawl.test.ts tests/web-map.test.ts tests/firecrawl.test.ts \
  tests/retrieval-capabilities.test.ts tests/protocol.test.ts tests/local-fetch.test.ts \
  tests/providers.test.ts tests/setup-key-tests.test.ts tests/setup-management.test.ts \
  tests/readiness.test.ts tests/credentials.test.ts
```

- 补测 `npm run test:watch -- --run tests/web-routing.test.ts -t 'operator-disabled|veto reported'` 复现两项失败。展开手动停用顺序后，`npm run test:watch -- --run tests/web-routing.test.ts -t 'disablement over missing'` 复现两项失败、一项通过。修正后 `npm test -- tests/web-routing.test.ts tests/abortable-wait.test.ts tests/key-pool.test.ts tests/searxng.test.ts` 4 文件 79 项通过。
- 按明确要求执行 `npm run check`，项目验证、类型检查、重建 dist 和全套 Vitest 均成功，58 个文件 791 项通过，零跳过。Linux 下运行，使用内置安装副本与构建后 CLI、MCP 入口测试。已校验本地链接、配置示例、旧状态读入和不兼容 Provider 状态拒绝。复核相对基线的完整变更和新文件，`git diff --check 3ae588c HEAD` 通过。
- 未调用真实服务或使用个人配置。未做原生 Windows/macOS、外部宿主、独立 Setup PTY、发布或在线端到端验证。无依赖、版本、清单或安装流程变更。忽略中止的读取可能继续运行，回退只适用于允许重试的普通读取。失败之间依旧按结果持锁记录顺序生效。
