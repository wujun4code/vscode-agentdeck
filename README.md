# AgentDeck

**AgentDeck** 是一款面向开发者的 **VS Code 插件 + 本地常驻守护进程**，让你既可以在 VS Code 内同时并发调度多个本地 AI 编码 Agent（**Antigravity CLI**、**OpenAI Codex CLI** 与 **Claude Code CLI**，通过 Git Worktree 自动隔离分支与文件变更），又可以通过 IM 软件（目前已内置 **Telegram**，可扩展企业微信 / Teams）在手机或桌面端远程下发任务、查看 Diff 并审批高危命令。

## 核心能力

- **多 Agent 并发调度**：统一接入 Antigravity CLI (`agy -p --output-format stream-json`)、OpenAI Codex CLI (`codex exec --json`) 与 Claude Code CLI (`claude -p --output-format stream-json --verbose`)，支持多轮上下文恢复（`conversation_id` / `thread_id` / `session_id`）及随时通过 `/agent` 切换引擎。
- **Git Worktree 自动隔离**：一键创建 `agent/<task>` 隔离工作树，Agent 改代码、跑测试不会污染你正在开发的当前分支。
- **本地常驻守护进程（零运行依赖）**：基于 Node.js 20+ 原生 API 构建的单例守护进程，通过 Unix Socket / Windows Named Pipe 与多个 VS Code 窗口双向 JSON-RPC 2.0 通信；关闭或切换 VS Code 窗口时，正在执行的 Agent 任务与 IM 会话不会中断。
- **IM 远程控制（无需公网 IP）**：Telegram 通道采用出站 Long Polling，开箱即用，并强制启用数字 User ID 白名单与高危 Shell 双向审批（手机端与 VS Code 端实时同步状态）。
- **原生 VS Code 体验**：Activity Bar 侧边栏视图（Workspaces & Worktrees / Agent Sessions / Pending Approvals）、当前编辑器选区与 Problems 诊断信息上下文注入、以及基于 `vscode.diff` 的原生 `HEAD ↔ Worktree` 变更审查。

## 架构概览

```text
Telegram (手机/桌面)
   │  HTTPS Outbound Long Polling (无需公网 IP)
   ▼
┌──────────────────────────────────────────────────────────┐
│  @agentdeck/daemon (Node 20+ 单例常驻进程，零第三方依赖)   │
│  ├── Telegram Gateway (白名单校验 / 流式编辑 / 审批回调)  │
│  ├── AgentDeckOrchestrator (路由 / 会话 / 审批状态机)     │
│  ├── Git Worktree Manager (agent/<task> 隔离管理)        │
│  └── Agent Adapters: Antigravity (agy) | Codex | Claude  │
└───────────────▲──────────────────────────────────────────┘
                │ Unix Socket (~/.agentdeck/daemon.sock)
                │ 或 Windows Named Pipe (\\.\pipe\agentdeck-daemon)
                │ JSON-RPC 2.0 over NDJSON
┌───────────────▼──────────────────────────────────────────┐
│  agentdeck-vscode (VS Code / Antigravity IDE 瘦客户端)    │
│  ├── Activity Bar TreeViews (Workspaces/Sessions/Approvals)
│  ├── Workspace Context Bridge (活动文件 / 选区 / 诊断报错) │
│  └── Native Diff Review (vscode.diff HEAD ↔ Worktree)    │
└──────────────────────────────────────────────────────────┘
```

## 目录结构

```text
packages/
  protocol/           # 共享 TypeScript 协议类型与 NDJSON JSON-RPC 2.0 帧编解码
  daemon/             # 本地常驻守护进程（Telegram 网关、Antigravity/Codex/Claude Code 适配器、Worktree 管理）
  vscode-extension/   # VS Code 插件（自包含打包内置 daemon，可直接发布到 Marketplace）
docs/
  INSTALL.md                    # 完整本地安装与使用指南
  PUBLISH_VSCODE_MARKETPLACE.md # 发布到 VS Code Marketplace 与 Open VSX 指南
scripts/
  setup-m1.sh         # 一键编译守护进程并打包自包含 .vsix
```

## 文档导航

- **[完整安装与使用指南 (`docs/INSTALL.md`)](./docs/INSTALL.md)**：3 分钟完成本地安装、Antigravity/Codex CLI 准备、Telegram Bot 配置与常用指令。
- **[发布到 VS Code Marketplace 指南 (`docs/PUBLISH_VSCODE_MARKETPLACE.md`)](./docs/PUBLISH_VSCODE_MARKETPLACE.md)**：从创建 Azure DevOps PAT、注册 Publisher、本地打包验证到发布上线与 GitHub Actions 自动发版。

## 快速开始

```bash
# 1. 编译守护进程并打包自包含 VS Code 插件 (.vsix)
bash scripts/setup-m1.sh

# 2. 安装到 VS Code（或 Antigravity IDE）
code --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix

# 3. 在 VS Code 按 Cmd/Ctrl + Shift + P 执行：
#    AgentDeck: Configure Telegram Bot & Whitelist
```

## 开源协议

[MIT License](./LICENSE)
