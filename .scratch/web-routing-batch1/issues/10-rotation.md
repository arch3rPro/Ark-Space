# 可选 Provider 轮换

Status: resolved

## Comments

严格配置拒绝 webProviderStrategy，直接给上下文添加字段后仍只选择 Exa。拟新增可选 ordered / round-robin，省略即 ordered。每个能力独立记录上次预留的 Provider，按配置环顺序跳过不可用项，现有文件锁下原子预留，外部 I/O 前释放。显式请求、重试、回退不重复推进。验证 60 次分布、交错、并发、重启和候选变化。

## Answer

配置顶层增加可选 webProviderStrategy，round-robin 启用，ordered 或省略恢复顺序。严格状态可选 lastWebProvider 按能力存储上次预留 ID。60 次三家各 20 次，E 为 7/7/6，T、F 各 4/4/4/4/4。交错两种能力各 ETFETF，复用每家密钥轮次。并发三次共享路径，等待三家都进入调用后逆序释放，三个不同起点。真实 CLI 跨进程测试验证重启持续、SearXNG 经顺序授权后独立轮换实例。回退、重试、显式请求、禁用和不兼容项均验证。
