# UseGPT 操作参考

## 1. 配置 Tunnel

首次使用或连接失败时，在可信终端运行：

```bash
arks setup usegpt
```

配置和官方客户端都已准备好时，可用一条命令启动两个服务：

```bash
arks setup usegpt --start
```

在 ChatGPT 配置应用时，建议名称填写 `UseGPT`。已有应用显示的名称由 ChatGPT 的应用配置管理。对话里可以说“把刚才的报告存到 ArkSpace”。

填好 Tunnel ID、Artifact Hub 数据目录和 API key 后，可以在“默认存储位置”选择一个本机目录。后续报告和附件按原名写入那里，也可以在 ChatGPT 对话中指定该位置下的子目录。若有同名但内容不同的文件，会在新文件名后加 `(2)` 等序号。不要把 API key 放进提示词、任务内容、Artifact 或 Handoff。


```bash
arks usegpt status --json
```

## 客户端准备

当前源码会按顺序检查 `USEGPT_TUNNEL_CLIENT` 指定的绝对路径、ArkSpace 私有 tools 目录和系统 `PATH`。显式路径无效时会报错，不会改用其他客户端，也不会修改外部文件权限。

在 `arks setup usegpt` 填好配置后选择 Tunnel 行。Linux x64/ARM64 缺少客户端时，界面显示官方来源、固定版本和安装位置，默认取消；确认后下载、校验 SHA-256、安装并继续启动。打开页面和保存配置不下载。下载时会显示已接收的 MiB 和耗时，服务器提供总大小时还会显示百分比。按 Esc 或点击取消操作可中止下载。失败或取消后，回到同一页面选择 Tunnel 即可重试。

如需明确授权非交互安装：

```bash
arks usegpt tunnel install --confirm
arks usegpt tunnel start
```

不带 `--confirm` 的 install 不下载。`setup usegpt --start` 和 `tunnel start` 只启动已有客户端，缺失时会引导进入 Setup。安装固定为官方 `v0.0.21`，从 `persistent.oaistatic.com` 下载官方 runtime 压缩包（x64 8.20 MiB，ARM64 7.35 MiB），SHA-256 取自[官方版本校验清单](https://persistent.oaistatic.com/tunnel-client/v0.0.21/SHA256SUMS.txt)。客户端安装在 ArkSpace 配置根目录下的 `tools/tunnel-client-0.0.21-<platform>-<arch>/`，不需要 sudo，也不修改 PATH。支持分段的服务器最多并行传输四段。下载连续两分钟无数据或总耗时达到三十分钟时超时，大小上限为 160 MiB。

macOS 按官方推荐使用 Homebrew（需先获得环境变更授权）：

```bash
brew install openai/tools/tunnel-client
```

其他平台从 [官方发布页](https://github.com/openai/tunnel-client/releases) 获取适用客户端，解压后将 `USEGPT_TUNNEL_CLIENT` 设置为其绝对路径。Setup 会显示该平台的安装指引，不会下载不匹配的文件。不要绕过 macOS Gatekeeper。

## 2. 启动服务

在 ChatGPT 发布结果前，启动 Hub 和 Tunnel：

```bash
arks usegpt daemon start
arks usegpt tunnel start
```

这两个命令都是后台启动，命令返回后可以关闭终端。检查状态：

```bash
arks usegpt daemon status
arks usegpt tunnel status
```

两者都显示 `running: true` 才继续让 ChatGPT 发布结果。

如果 Tunnel 没有启动，先检查启动返回的 `error.code` 和 UseGPT 页面内结果。`client_missing` 表示需要安装；`client_invalid` / `client_spawn_failed` 表示路径、执行权限或平台不匹配；`client_exited` 表示客户端启动即退出，应检查日志；`startup_timeout` 表示启动等待超时，重试前先检查状态。错误结果不回显客户端原始输出。

确认配置与客户端后再重试：

```bash
arks setup usegpt
arks usegpt tunnel start
```

## 3. 获取 ChatGPT 的任务结果

ChatGPT 完成任务后，按下面顺序找结果：

```bash
arks usegpt project list --json
arks usegpt task list --project-id <project-id> --json
arks usegpt artifact list --project-id <project-id> --task-id <task-id> --json
```

使用用户指定的项目、任务和 Artifact。只有在用户没有提供 ID 时，才根据任务名称和最近更新时间选择，并把选择结果告诉用户。

文本 Artifact 用固定版本读取：

```bash
arks usegpt artifact read <artifact-id> --revision <revision> --json
```

读取结果时确认：

- `availability` 是 `available`。
- 返回的 `revision` 等于请求的 revision。
- `eof` 是 `true`，或继续使用返回的 `nextOffset` 分页。
- 需要报告时引用 Artifact ID、revision、sizeBytes 和 sha256。

Use the built-in export command for binary files:

```bash
arks usegpt artifact export <artifact-id> \
  --revision <revision> \
  --output-dir /tmp/usegpt-export \
  --json
```

It writes to a private temporary subdirectory and verifies size and SHA-256 before reporting success. Use `node scripts/usegpt-verify-file.mjs` only from a source checkout.

The default operation is to retrieve the completed Artifact; do not start a separate Agent worker just to read a result. Use Handoff/worker only when the task explicitly asks another Agent to produce a new Artifact.


如果任务要求 Agent 接着处理，先查看交接：

```bash
arks usegpt handoff list --project-id <project-id> --json
```

再按接收者领取或运行配置好的 Agent worker。Handoff 中的 `artifactRefs` 是固定输入，必须使用其中的 `artifactId + revision`，不能替换成最新版本。

Handoff 完成只表示 Agent 交付已写回 Hub，不代表业务 Task 自动完成。业务确认后再完成 Task。

## 其他主机的 Agent 读取资料库

在资料库主机 A 上运行 `arks setup usegpt`，进入“远程读取”。设置监听 IP 和端口，再填写 B 可以访问的完整连接地址，例如 `https://library.example.org/mcp`。HTTPS 反向代理可以转发到 A 默认监听的 `127.0.0.1:8787`；在加密的 VPN 内也可以绑定 A 的 VPN IP。选择“启动读取服务”，服务独立于 Setup 和 ChatGPT Tunnel 运行。

选择“创建令牌并复制连接配置”，输入 B 的名称并保存。粘贴到 B 的 Agent 的 Streamable HTTP 配置中。每个令牌允许读取整个 UseGPT 资料库，A 上只保存摘要。复制使用终端的 OSC 52 剪贴板功能。如终端不支持，可在可信终端运行 `arks usegpt access issue <新名称>` 获取一次性显示的令牌，与“复制连接模板”配合使用。撤销入口在同一页面，也可以运行 `arks usegpt access revoke <名称>`。模板中的 `Authorization` 请求头使用 `Bearer <令牌>`。

B 可以说“找一下昨天的竞品调研”。通过 `usegpt_list_files` 按名称、可选项目及保存时间筛选；将用户时区下的日期换算成带时区的 `since`（含）和 `before`（不含）。同名候选展示项目、保存时间和版本。用选中的文件编号和固定版本调用 `usegpt_read_file`，按 `nextOffset` 分页直至 `eof`。A 上保存的新版本不会改变已选版本的内容。二进制文件支持查询信息；正文读取支持文本。

前台部署命令为 `arks mcp serve --transport http`，可用 `--host`、`--port` 覆盖当次监听设置。Setup 的“检查本机监听”验证 A 的服务实例，从 B 列文件和读正文可验证 B 的网络与令牌。

## 按需交给另一个 Agent

本地 Agent 可以直接阅读结果。需要让指定接收者领取后续任务时，再创建 Handoff：

```bash
arks usegpt handoff create --project-id <project-id> --task-id <task-id> --to agent:next --instruction "Review the report" --artifact-refs '[{"artifactId":"<artifact-id>","revision":1}]' --json
arks usegpt handoff pull --to agent:next --json
```

把领取回执里的 `data.inputPath` 交给接收者。完成或失败时携带该文件中的 `claimToken` 和 `generation`。领取结果不明时先检查状态，避免重复执行。创建交接记录后，接收者需要主动领取，或由已配置的 worker 处理。

## 清理项目或任务

用 `arks usegpt delete preview --task-id <task-id> --json` 检查影响范围。逻辑删除的任务可以通过 `arks usegpt task restore <task-id> --json` 恢复。永久清除需要用户明确确认预览范围，仍有引用的共享文件会保留。

## 异常处理：先诊断，再操作

遇到“找不到结果”“无法发布”“Tunnel 断开”“Handoff 没有变化”时，按顺序检查：

```bash
arks usegpt status --json
arks usegpt daemon status
arks usegpt tunnel status
```

判断方式：

- 配置错误、API key 缺失或 Tunnel ID 缺失：运行 `arks setup usegpt` 修复。
- Hub 未运行：运行 `arks usegpt daemon start`。
- Tunnel 未运行：运行 `arks usegpt tunnel start`。
- Hub 和 Tunnel 都运行但没有结果：重新列出 Project、Task、Artifact，确认项目 ID、任务 ID、Artifact ID 和固定 revision；不要猜测最新文件。
- Artifact 是 `pending` 或 `failed`：等待 ChatGPT 完成或报告发布错误。
- Handoff 是 `claimed`、`running` 或 `unknown`：检查执行记录和 Handoff 状态，不要自动重复领取或重放。

Tunnel 日志位置：

```text
~/.arkspace/usegpt/.tunnel/tunnel.log
```

诊断结束标准：配置有效、Hub 与 Tunnel 都是 running，并且能按固定 Artifact revision 读取或导出结果；否则报告具体卡在哪一项。
