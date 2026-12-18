# 普通读取的尝试时限

Status: claimed

## Comments

假时钟 15 秒，三家可用，Exa 忽略中止且不返回。search 与 fetch 都仅调用 Exa，耗尽总时限后 transient、safeToRetry=false。拟按允许 network 回退的可用候选分配剩余预算，单次超时与总超时和用户取消分开。
