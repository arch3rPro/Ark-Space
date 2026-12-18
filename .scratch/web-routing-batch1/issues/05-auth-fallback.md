# 跨请求认证回退

Status: resolved

## Comments

同状态单键 Exa 401、Tavily 健康。默认结果 auth → Tavily，实际调用 E、T。允许 auth 时结果 T、T，实际 E、T、T。显式 Exa 结果 auth、config，仅 E 一次。403 两次均 permission，调用 E、E。后两种正确调用边界应保留，认证禁用池按 auth 判定回退。

## Answer

默认同状态两次均 auth，仅第一次调用 Exa。允许 auth 时两次成功，先 E、T 再 T。显式 Exa 两次 auth，仅一次 E。403 两次 permission，均调用 E。保留原有显式固定与 403 分类。
