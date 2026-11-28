# AgentDeck 安装与使用指南

本指南帮助你从零完成 **AgentDeck** 的安装、编码 Agent CLI 准备、Telegram 机器人配置以及日常使用。

---

## 一、环境前置要求

在安装插件前，请确保本机满足以下条件：

| 组件 | 要求 | 验证命令 |
| --- | --- | --- |
| **VS Code**（或 Antigravity IDE / Cursor） | `>= 1.90.0` | `code --version` |
| **Node.js** | `>= 20.0.0`（用于运行本地守护进程） | `node -v` |
| **Git** | `>= 2.25`（用于 Git Worktree 隔离） | `git --version` |
| **Antigravity CLI**（可选，推荐） | 已安装并完成登录 | `agy --version` |
| **OpenAI Codex CLI**（可选，推荐） | 已安装并完成登录 | `codex --version` |
| **Claude Code CLI**（可选，推荐） | 已安装并完成登录 | `claude --version` |

> **说明**：至少安装 `agy`、`codex` 或 `claude` 其中一个即可使用；安装多个时，可在 VS Code 或 Telegram 中随时切换。

### 如何准备本地 Agent CLI

1. **Antigravity CLI (`agy`)**
   - 如果你使用 Antigravity IDE，打开命令面板执行 `Install 'agy' command in PATH`，确保终端直接运行 `agy --version` 可输出版本号。
   - AgentDeck 通过非交互式流式命令 `agy -p --output-format stream-json` 与之通信，并通过 `--conversation <id>` 保持多轮上下文。

2. **OpenAI Codex CLI (`codex`)**
   ```bash
   npm install -g @openai/codex
   codex login
   codex --version
   ```
   - AgentDeck 通过 `codex exec --json` 启动新任务，并通过 `codex exec resume <thread_id> --json` 续接多轮对话。

3. **Claude Code CLI (`claude`)**
   ```bash
   npm install -g @anthropic-ai/claude-code
   claude --version
   ```
   - 首次运行 `claude` 按提示完成登录认证（或配置 `ANTHROPIC_API_KEY`）。
   - AgentDeck 通过非交互式流式命令 `claude -p --output-format stream-json --verbose --permission-mode acceptEdits` 调用，并通过 `--resume <session_id>` 保持多轮上下文。

---

## 二、安装 AgentDeck 插件

### 方式 A：从 VS Code Marketplace 安装（推荐给普通用户）

1. 打开 VS Code 左侧 **Extensions**（`Cmd/Ctrl + Shift + X`）。
2. 搜索 **`AgentDeck`** 并点击 **Install**。
3. 插件已内置零依赖本地守护进程（`daemon/index.mjs`），无需克隆源码或手动安装依赖。

### 方式 B：从本仓库源码构建并安装 `.vsix`（开发者 / 自托管）

```bash
# 1. 克隆仓库（或解压下载的 agentdeck-m1-vscode.zip）
git clone https://github.com/<你的用户名>/<你的仓库名>.git
cd <你的仓库名>

# 2. 一键构建自包含守护进程与 .vsix 安装包
bash scripts/setup-m1.sh

# 3. 安装到 VS Code
code --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix

# 如需安装到 Antigravity IDE：
agy --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix
```

安装完成后重启 VS Code，左侧 Activity Bar 会出现 **AgentDeck**（信号塔图标）。

---

## 三、配置 Telegram 远程控制（3 分钟）

AgentDeck 采用 **Telegram Bot API Outbound Long Polling**，无需公网 IP、域名或内网穿透。

### 1. 创建 Telegram Bot 获取 Token
1. 在 Telegram 搜索官方机器人 **`@BotFather`**。
2. 发送 `/newbot`，按提示输入 Bot 名称和以 `bot` 结尾的用户名。
3. 复制生成的 Bot Token（格式类似 `7123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxx`）。

### 2. 获取你自己的数字 User ID（用于白名单鉴权）
1. 在 Telegram 搜索 **`@userinfobot`**（或 `@raw_data_bot`）并发送任意消息。
2. 记录返回的数字 `Id`（例如 `19842201`）。
3. **安全提示**：AgentDeck 守护进程会严格拒绝所有不在白名单中的 Telegram 用户消息。

### 3. 在 VS Code 内完成一键配置
1. 按 `Cmd/Ctrl + Shift + P` 打开命令面板。
2. 运行 **`AgentDeck: Configure Telegram Bot & Whitelist`**。
3. 依次粘贴你的 Bot Token 和数字 User ID（多个 ID 用英文逗号分隔）。
4. 插件会自动将配置写入 `~/.agentdeck/config.json`（权限 `0600`）并自动启动/重启后台守护进程。

> 也可以在命令行初始化配置：
> ```bash
> node packages/daemon/dist/index.mjs init "<BOT_TOKEN>" "<USER_ID>"
> ```

配置文件 `~/.agentdeck/config.json` 示例：

```json
{
  "worktreeBaseDir": "~/.agentdeck/worktrees",
  "defaultEngine": "antigravity",
  "telegram": {
    "botToken": "7123456789:AAH...",
    "allowedUserIds": ["19842201"],
    "pollTimeoutSec": 25,
    "editThrottleMs": 1400
  },
  "antigravity": {
    "binaryPath": "agy",
    "extraArgs": [],
    "requireApprovalForShell": true
  },
  "codex": {
    "binaryPath": "codex",
    "sandboxMode": "workspace-write",
    "extraArgs": []
  },
  "claudeCode": {
    "binaryPath": "claude",
    "permissionMode": "acceptEdits",
    "extraArgs": []
  }
}
```

---

## 四、日常使用方式

### 在 VS Code 内部使用
- 点击左侧 **AgentDeck** 侧边栏，可查看：
  - **Workspaces & Worktrees**：已注册的 VS Code 窗口及所有隔离工作树，支持一键新建 Worktree 或在新窗口打开。
  - **Agent Sessions**：所有正在运行或已完成的 Antigravity / Codex 会话，展开可点击变更文件直接呼出原生 `vscode.diff` 审查。
  - **Pending Approvals**：高危命令待审批列表，支持一键允许或拒绝。
- 命令面板可执行 **`AgentDeck: Send Prompt to Agent (Antigravity / Codex)`**，自动携带当前活动文件与报错诊断下发任务。

### 在 Telegram 远程使用

直接在 Telegram 给你的 Bot 发自然语言任务，或使用以下内置指令：

| 指令 | 说明 |
| --- | --- |
| `/agent antigravity` / `/agent codex` / `/agent claude` | 切换当前会话使用的编码 Agent 引擎 |
| `/projects` | 查看所有在线的 VS Code 窗口和仓库列表 |
| `/use <序号或名称>` | 切换当前聊天绑定的目标工作区 |
| `/worktree <任务名>` | 创建并切换到隔离分支 `agent/<任务名>` 对应的 Git Worktree |
| `/context` | 抓取当前 VS Code 活动文件、选中代码与 Problems 报错，附加到下一条指令 |
| `/diff` | 查看当前 Worktree 的 `git diff --stat` 变更摘要 |
| `/new` | 开启全新的对话 / Codex 线程 |
| `/resume <会话ID>` | 恢复指定的 Antigravity `conversation_id` 或 Codex `thread_id` |
| `/status` | 查看当前绑定项目、引擎、会话与待审批状态 |
| `/stop` | 向正在运行的 Agent 进程发送 `SIGINT` 中断执行 |

---

## 五、常见问题排查

1. **状态栏显示 `AgentDeck: Offline` 或找不到守护进程**
   - 确认本机 `node -v` 为 `>= 20.0.0`。
   - 按 `Cmd/Ctrl + Shift + P` 执行 **`AgentDeck: Start / Reconnect Daemon`**。
2. **Telegram 发消息没有回复**
   - 检查 `~/.agentdeck/config.json` 中的 `allowedUserIds` 是否包含你的数字 User ID。
   - 检查网络是否能访问 `https://api.telegram.org`（如需代理，可在系统环境变量中配置 `HTTPS_PROXY` 后重启守护进程）。
3. **提示 `spawn agy ENOENT` / `spawn codex ENOENT` / `spawn claude ENOENT`**
   - 说明 CLI 不在默认 `PATH` 中，请在 `~/.agentdeck/config.json` 中将对应 `binaryPath` 填为绝对路径（通过 `which agy`、`which codex` 或 `which claude` 获取）。
