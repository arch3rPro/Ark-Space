# 普通读取的尝试时限

Status: resolved

## Comments

假时钟 15 秒，三家可用，Exa 忽略中止且不返回。search 与 fetch 都仅调用 Exa，耗尽总时限后 transient、safeToRetry=false。拟按允许 network 回退的可用候选分配剩余预算，单次超时与总超时和用户取消分开。

## Answer

普通自动读取在允许 network 回退时分配剩余时限。假时钟第 5000 ms 中止忽略信号的 Exa，Tavily 立即成功，Firecrawl 零调用，密钥仍启用。取消或总超时为 transient 且禁止重试。禁用、耗尽的候选不占预算。补测中止回调当场报告 safeToRetry=false 曾被提前切换覆盖，现等待当前事件循环的拒绝结果，保留否决。资源清理仍用原等待窗口。
