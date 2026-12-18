# 可选 Provider 轮换

Status: claimed

## Comments

严格配置拒绝 webProviderStrategy，直接给上下文添加字段后仍只选择 Exa。拟新增可选 ordered / round-robin，省略即 ordered。每个能力独立记录上次预留的 Provider，按配置环顺序跳过不可用项，现有文件锁下原子预留，外部 I/O 前释放。显式请求、重试、回退不重复推进。验证 60 次分布、交错、并发、重启和候选变化。
