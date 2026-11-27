# 三个入口与机制，怎样选择

**`grill-me` 是普通访谈入口，`grill-with-docs` 在同一访谈上增加领域建模；你提供的 `grilling.md` 是底层机制说明。** 需要直接调用底层访谈时，使用实际的 `grilling` Skill。

本次回放统一核对 Commit `6f7f7831a625f040a8e06a0e7954826b87ce775a`。

关系图应表达三条调用：`grill-me → grilling`，`grill-with-docs → grilling`，`grill-with-docs → domain-modeling`。两个入口供选择，图中并列展示。对应源码：[普通入口](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/productivity/grill-me/SKILL.md#L7)、[文档入口](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/grill-with-docs/SKILL.md#L7)。可视化随本次交付内联展示。

| 选择 | 做什么 | 什么时候用 |
| --- | --- | --- |
| `grill-me` | 追问计划、假设和决策，形成共同理解 | 想把一个想法问清楚，主要结果留在对话中 |
| `grill-with-docs` | 同样追问，加上术语澄清、词汇表和适合记录的 ADR | 正在设计项目，需要把概念和重要取舍留给后续开发 |
| `grilling` | 提供共享访谈方法，按决策依赖组织轮次 | 直接访谈，或在自己的 Skill 中复用这套方法 |
| 链接中的 `grilling.md` | 解释方法、入口选择、常见问题与加载限制 | 了解原理或排查执行偏差 |

共同的访谈方式是：先问前提明确的问题，你的答案再解锁后续问题；每个问题给出建议，由你决定，结束后确认共同理解再行动。见[访谈规则](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/productivity/grilling/SKILL.md#L6-L30)。

以“设计团队知识库”为例：如果你要先确认服务谁、解决什么问题，选择 `grill-me`。如果还要统一“用户、组织、资料权限”的含义，并留下重要架构取舍，选择 `grill-with-docs`。它会及时更新已明确的术语；ADR 只建议用于难以逆转、需要背景解释、存在真实取舍的决策。见[领域建模规则](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/domain-modeling/SKILL.md#L42-L74)。

安装时把依赖一起准备好：普通入口需要 `grilling`；文档入口还需要 `domain-modeling`。作者记录过嵌套 Skill 加载失败的问题，使用时可以要求 Agent 确认已加载底层指令。见[依赖与加载说明](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/docs/productivity/grilling.md#L69-L73)。本次已核对五份原始文件；目标宿主的嵌套加载效果待实际调用验证。
