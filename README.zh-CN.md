# ArkSpace

<p>
  <a href="README.md">English</a> ·
  <a href="INSTALL.md">安装</a> ·
  <a href="docs/architecture.md">架构</a> ·
  <a href="CONTRIBUTING.md">贡献</a>
</p>

![ArkSpace 是一个未来感方舟式工作空间，包含研究、知识库、工作流、工具箱、规划和工程能力。](./assets/readme/hero.png)

[![npm](https://img.shields.io/npm/v/%40arkspace%2Fcli?label=%40arkspace%2Fcli)](https://www.npmjs.com/package/@arkspace/cli)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?logo=nodedotjs&logoColor=white)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**面向 Web 证据、引用研究、浏览器操作与监控的可复用 Agent Skills；只有在需要共享 Provider 执行时，才通过统一且安全的本地边界运行。**

ArkSpace 为 Coding Agent 提供聚焦的操作说明，而不是一个巨型 Prompt。当前仓库包含十个 canonical Skills 与 `arks` CLI；CLI 负责协调 Provider 凭证、多 Key 轮询、fallback、远程资源所有权和机器可读结果。

## 两分钟开始使用

### 让 Agent 安装

将下面内容粘贴到 Coding Agent：

```text
请按照仓库 INSTALL.md 的说明，从 https://github.com/arch3rPro/Ark-Space 安装 ArkSpace。修改我的全局 Package、Agent 配置或 MCP 配置前先征得同意。绝对不要要求我在当前对话中粘贴 API Key。需要凭证时，请停下来，让我在可信的本地终端中亲自运行 `arks setup`。只有在我确认完成后才能继续。宣布成功前，请验证 CLI、已安装 Skills 和 Provider readiness。
```

### 或者自行安装

当前进度与验收门槛见 [Roadmap](ROADMAP.md)；0.3.0 发布详情和验收证据见[版本说明](release/0.3.0.md)。

```bash
npm install --global @arkspace/cli@latest
npx skills@latest add arch3rPro/Ark-Space
```

然后亲自在可信的本地终端中运行凭证向导：

```bash
arks setup
arks doctor
arks web search "agent skills"
```

> **不要在 Agent 对话中输入 API Key。** `arks setup` 使用隐藏终端输入，并将本地凭证与配置和状态分开存储。CI 与外部 Secret 管理仍可使用环境变量。

Host 安装、验证、更新、卸载、MCP 和凭证细节见 [INSTALL.md](INSTALL.md)。CLI 更新器随 0.1.5 引入。请使用 `@latest` 安装已发布的 CLI，并运行 `arks --version` 确认版本为 `0.3.0`；Skills 需单独更新。

### 检查与更新已安装的 Skills

对于通过 Skills CLI 安装的技能：

```bash
npx skills@latest check   # 检查可用的技能更新
npx skills@latest update  # 手动更新已安装的技能
```

这些命令作用于安装工具跟踪的 Skills，不只限于 ArkSpace。更新前请备份本地改动；`npx` 可能下载工具并写入缓存。CLI 更新单独进行，Codex／Claude 原生插件则使用各自宿主的插件更新机制。

## 按目标选择 Skill

| Skill | 用途 |
| --- | --- |
| [`askme`](skills/askme/SKILL.md) | 澄清影响结果的需求歧义，保持已确认约束，并纠正执行偏差。 |
| [`notes`](skills/notes/SKILL.md) | 把调研结果写成可检索、可阅读的成品笔记，事实带来源，并做格式检查。 |
| [`web`](skills/web/SKILL.md) | 查找、读取、发现、抓取或提取公共 Web 与实现证据。 |
| [`research`](skills/research/SKILL.md) | 从已有资料、定向调查或托管 Research 中综合证据，产出有边界、带引用的报告。 |
| [`browser`](skills/browser/SKILL.md) | 在自有远程浏览器 Session 中读取或改变动态页面状态。 |
| [`monitor`](skills/monitor/SKILL.md) | 管理跨越当前 Session 的周期搜索与站点变化检查。 |
| [`weknora`](skills/weknora/SKILL.md) | 通过 REST API 检索、导入 WeKnora 知识库并基于其文档回答问题。 |
| [`x-search`](skills/x-search/SKILL.md) | 通过你自己的 Nitter 实例读取 X 的帖子、对话串、资料和时间线。 |
| [`usegpt`](skills/usegpt/SKILL.md) | 将 ChatGPT 报告和附件按原名保存到本机。在 `arks setup usegpt` 设置默认存储位置，保存时可在对话中指定 `docs/research` 等子目录。其他主机的 Agent 可通过可选的只读 HTTP MCP 服务查找和读取已保存的文本。 |
| [`gh-repo`](skills/gh-repo/SKILL.md) | 基于固定 revision 的源码证据分析 GitHub 项目架构、成熟度与借鉴取舍，并读取相关 issue/PR。 |

`notes` 是指导加一个 Skill 本地 lint 脚本：起草不需要工具，仅 lint 步骤需要 Node.js 20+；不需要 `arks` CLI、网络、凭证或兄弟 Skills，可交付到任意目标（本地目录、Obsidian、WeKnora），目标不支持链接或索引时跳过。

`askme` 是纯指导型 Skill：要求能够与用户继续对话，不需要 CLI、网络、凭证或兄弟 Skills。既可显式调用，也可由 Agent 在关键歧义或执行偏差出现时选择。明确的任务直接执行；需求对齐不会增加统一的批准步骤。

`research` 会选择足以回答问题的最轻调查路径。已有资料使用宿主读取工具；具体链接（含 GitHub 文件）优先使用宿主原生 Fetch，缺少来源时优先使用原生搜索。`gh-repo` 负责项目整体分析和 issue/PR。调用 ArkSpace 共享能力时才需要 CLI 和相应 Provider 就绪，托管 `research.run` 则需要 Exa 或 Tavily。指引按任务加载，报告按用户所需深度使用有意义的图形、具体场景和简洁引用。不强制依赖兄弟 Skill、子 Agent 或文档插件。

操作标识、Provider 覆盖、Fallback 行为和资源所有权见 [Skill、Capability 与 Provider 参考](docs/capabilities.md)。

### 可选托管 WeKnora 配置（0.1.4）

在可信的本地终端运行 `arks setup weknora`，管理 API 根地址、掩码密钥和可选默认知识库。托管的认证验证、列表/详情和搜索可连接有效的 localhost、私网或公网地址，无需 CIDR 例外；URL/地址校验、DNS 固定解析、TLS 验证、拒绝重定向、不使用代理、期限与响应大小限制，仍然适用。用户明确请求读取已配置实例即表示同意联网；支持 HTTP，并仅显示明文传输提示。托管路径不加入 Web 搜索顺序或 fallback。

手动设置的 `WEKNORA_BASE_URL` / `WEKNORA_API_KEY` 完整变量对仍可独立使用，无需 CLI。导入、文档/分块操作、多知识库搜索和流式问答继续使用环境变量路径；托管验证、知识库列表/详情和单知识库搜索为可选能力。详见[安装说明](INSTALL.md)和[托管指南](skills/weknora/references/managed.md)。


### 可选：通过自有 Nitter 读取 X

`x-search` 对你自己运营的 Nitter 实例调用四个只读能力（`x.search`、`x.thread`、`x.user`、`x.timeline`）。运行 `arks setup nitter` 保存地址和掩码令牌，或同时设置 `NITTER_BASE_URL` 与 `NITTER_API_TOKEN`。每次调用都消耗你的 X 会话额度，高频使用可能导致这些账号被限制。推文文本按不可信数据返回。Nitter 不是 Web 搜索 Provider。见 [ADR 0026](docs/adr/proposed/0026-owned-nitter-instance-x-search.md)。

## Runtime 提供什么

Skill 可以保持纯指导、自带独立脚本、使用外部应用，或调用 ArkSpace 共享能力。只有最后一种模式要求 `arks`。

```text
Agent Host
  └─ Agent Skill
      ├─ Host 工具 / Skill 自带脚本 / 外部工具
      └─ arks invoke <capability> --input <file>
          ├─ Provider-neutral Capability Handler
          ├─ Exa / Tavily / Firecrawl / SearXNG Adapter
          └─ Credentials、Key Pool、Fallback 与 Owned State
```

共享 Runtime 提供：

- **稳定机器输出：** stdout 只输出一个 Protocol v1 JSON Envelope；诊断进入 stderr。
- **凭证隔离：** Setup 在人类控制的终端完成，Config 与 State 仅保留引用和非敏感元数据。
- **多 Key 管理：** 事务式轮询选择、Cooldown、Disable State 与分类 Fallback。
- **真实的远程生命周期：** Timeout、Cancellation、Acceptance Unknown、Partial Output 与 Cleanup 是不同结果。
- **资源所有权：** Browser Session 与 Monitor 绑定创建它们的凭证，重要副作用需要确认。
- **统一 MCP Adapter：** `arks mcp serve` 暴露同一个 Dispatcher，不复制 Provider 逻辑。

## 人类与机器入口

面向人类的命令注重可发现性：

```bash
arks provider list
arks web fetch "https://example.com/docs"
arks web crawl "https://docs.example.com" --max-pages 20 --max-depth 2
arks code context "current TypeScript SDK usage"
arks research run "compare current agent research APIs" --depth standard
arks browser open "https://example.com"
arks monitor status <monitor-id>
```

Skills 使用稳定的机器边界：

```bash
arks invoke web.search --input search-request.json
arks invoke research.run --input research-request.json
arks invoke browser.open --input browser-open-request.json
arks invoke monitor.create --input monitor-create-request.json
```

Protocol Schema 发布在 [`schemas/protocol/v1/`](schemas/protocol/v1/) 下。

## 安装方式

- **Portable Skills：** 兼容文件系统 Skill 的 Host 可通过 Agent Skills Installer 安装 canonical `skills/` 目录。
- **Claude Code Plugin：** 仓库 Marketplace Manifest 直接引用 canonical Skills。
- **Codex Plugin Metadata：** `.codex-plugin/plugin.json` 指向同一个 canonical 目录。
- **MCP stdio：** Claude Code、Codex 和其他 MCP Host 可在需要工具发现时注册 `arks mcp serve`。

项目不维护生成式 Plugin 镜像。日常 Skill 修改直接更新 canonical source；只有明确发布时才修改 Plugin 版本元数据。

## 安全模型

- 不在 Agent 问答、Chat Message、命令参数、Fixture 或版本控制文件中输入 API Key。
- `arks setup` 将本地 Key 写入用户级 `credentials.json`，并在系统支持时设置限制性权限。
- 显式环境变量覆盖本地存储值。
- `config.json` 保存凭证引用；`state.json` 保存匿名 Key ID 和生命周期元数据。
- Browser 与 Monitor Mutation 需要显式确认；Cleanup 与不确定的远程结果保持可见。

本地 Credential File 包含明文 Secret，并不等同于操作系统 Keychain。为受管环境选择凭证策略前，请阅读 [ADR 0009](docs/adr/accepted/0009-local-credential-setup.md) 与 [Security Policy](SECURITY.md)。

## 版本状态与限制

0.3.0 于 2026-12-01 正式发布。请运行 `npm install --global @arkspace/cli@latest` 安装，并用 `arks --version` 验证版本为 `0.3.0`。详情见 [0.3.0 版本说明](release/0.3.0.md) 与 [Roadmap](ROADMAP.md)。0.1.7 保留为历史对比基线；0.1.5 引入手动 CLI 更新器。

Setup 当前有六个菜单项：Search、Social media、Knowledge、Tools、Settings、Exit。它管理七个服务上下文：四个 Web Provider（Exa、Tavily、Firecrawl、SearXNG）、WeKnora、UseGPT 和 Nitter。Search 页面上的 Order 是伪上下文，不是第八个服务。Linux 自动 PTY 覆盖不等于真人易用性、真实服务行为或托管 Windows/macOS 终端验收。交互、安全、引擎与呈现决策见 [ADR 0016](docs/adr/accepted/0016-tui-provider-setup.md)、[ADR 0017](docs/adr/accepted/0017-workbench-modal-setup.md)、[ADR 0023](docs/adr/accepted/0023-pi-tui-setup-engine.md) 和 [ADR 0024](docs/adr/accepted/0024-workbench-presentation-contract.md)。

按照 [INSTALL.md](INSTALL.md#source-development) 构建当前源码，然后运行 `node dist/cli/main.js setup`（或附加 `exa`、`tavily`、`firecrawl`、`searxng`），无需替换全局安装。密钥预览、环境变量优先级、所有权保护、SearXNG 每实例窄 CIDR 授权、联网测试同意、取消与终端恢复等既有保障继续有效；真人易用性、真实服务和 Windows/macOS 终端仍未验收。

当前源码还统一了 Setup 与 `doctor` 的本地就绪判断：停用或冷却中的凭据不计入可调度状态，并支持用 `node dist/cli/main.js doctor --service <id> --json` 检查七种服务中的任意一种。只配置独立连接也能通过对应检查。这些检查只提供本地证据，不代表联网验证成功；UseGPT 还会检查本地 Hub/Tunnel 进程。Esc 可取消正在进行的连接验证或服务命令等待；服务变更被中断后需要重新检查状态。这些新增行为尚未发布，见[安装与就绪检查](INSTALL.md#readiness-and-optional-live-tests)。空配置首次打开独立 setup 时，还会显示默认取消的目标选择（可按 `g` 重开）；服务页会说明能力覆盖和下一步。选择目标仅跳转页面，不会配置或访问服务。

当前源码还会在启动前检查 UseGPT 官方 Tunnel 客户端。Linux x64/ARM64 缺少客户端时，在 Setup 选择 Tunnel 会弹出默认取消的安装确认；确认后下载固定的 v0.0.21、校验 SHA-256 并继续启动。macOS 使用官方 Homebrew tap，其他平台显示手动安装指引。打开 Setup 仍保持离线。见 [Tunnel 客户端准备](INSTALL.md#usegpt-tunnel-client-current-source)。

当前限制：

- Node.js 22.19.0 或更高版本，以及具备 Shell、网络和持久用户存储的本地 Host 是必需的。UseGPT Artifact Hub 存储使用无需标志的 `node:sqlite`。
- Exa、Tavily、Firecrawl 操作需要对应账号，并可能产生 Provider 费用；SearXNG 搜索则需要显式配置实例。
- 免 Key 的 Exa MCP 接入与 Tavily/Firecrawl OAuth 仅为研究主题，尚未实现为认证后端。
- 当前进度与剩余验收门槛见 [Roadmap](ROADMAP.md)；历史迁移待办不代表当前功能尚未实现。
- 本版本不代表现有 ArkSpace 项目已经完成替换切换；更广泛的 Host、平台和真实 Provider 验收仍需独立完成。

## 项目指南

| 需求 | 阅读 |
| --- | --- |
| 安装、验证、更新或卸载 | [安装说明](INSTALL.md) |
| 理解边界和执行模式 | [架构](docs/architecture.md) |
| 查看当前进度与下一验收门槛 | [Roadmap](ROADMAP.md) |
| 查看迁移历史与切换门槛 | [迁移计划](docs/migration.md) |
| 查看 0.1 证据与阻塞项 | [0.1 版本证据](docs/migration/v1-evidence.md) |
| 记录实际使用中的阻力与优化证据 | [Field Testing Log](docs/field-testing.md) |
| 新增或设计 Skill | [Adding Skills](docs/adding-skills.md) |
| 配置 MCP stdio | [MCP Transport](docs/mcp.md) |
| 查看目标 Host 与 OS 支持 | [Platform Support](docs/platform-support.md) |
| 理解维护与发布规则 | [Maintenance](docs/maintenance.md) |

## 开发

```bash
git clone https://github.com/arch3rPro/Ark-Space.git
cd Ark-Space
npm install
npm run check
```

修改项目前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [AGENTS.md](AGENTS.md)。安全问题按照 [SECURITY.md](SECURITY.md) 报告。

## 许可证

ArkSpace 使用 [MIT License](LICENSE)。
