# AgentDeck — Multi-Agent & IM Control Plane for VS Code

AgentDeck is a VS Code extension paired with a persistent local daemon that lets developers orchestrate multiple AI coding agents (Antigravity CLI, OpenAI Codex CLI & Claude Code CLI) in parallel inside VS Code and communicate with them remotely from IM apps (Telegram first):
- **Singleton Out-of-Process Daemon** (`packages/daemon`): zero runtime npm dependencies on Node.js 20+, Unix Socket / Windows Named Pipe JSON-RPC 2.0 server, Git Worktree lifecycle manager, Antigravity CLI (`agy`), OpenAI Codex CLI (`codex`), and Claude Code CLI (`claude -p --output-format stream-json --verbose`) runners, plus Telegram Bot API Long Polling gateway.
- **VS Code / Antigravity IDE Extension** (`packages/vscode-extension`): thin client with Activity Bar TreeViews (`Workspaces & Worktrees`, `Agent Sessions`, `Pending Approvals`), `protocolVersion` anti-split-brain handshake, active editor/Diagnostics context bridge, bidirectional approvals, and native `vscode.diff` review against Git `HEAD`.

## 3-Minute Quick Start

### Prerequisites
- Node.js `>= 20.0.0`
- Git `>= 2.25`
- One or more coding agent CLIs: **Antigravity CLI** (`agy --version`), **OpenAI Codex CLI** (`codex --version`), and/or **Claude Code CLI** (`npm i -g @anthropic-ai/claude-code` & `claude --version`)
- A Telegram Bot Token (from `@BotFather`) and your numeric Telegram User ID (from `@userinfobot`)

### Step 1: Build Daemon & Package VS Code Extension
```bash
bash scripts/setup-m1.sh
```

### Step 2: Configure Telegram Bot & Whitelist
Either run the Daemon init command:
```bash
node packages/daemon/dist/index.mjs init "<BOT_TOKEN>" "<YOUR_TELEGRAM_USER_ID>"
```
Or inside VS Code press `Cmd/Ctrl + Shift + P` and run:
`AgentDeck: Configure Telegram Bot & Whitelist`

### Step 3: Install `.vsix` into VS Code or Antigravity IDE
```bash
code --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix
# Or in Antigravity IDE:
agy --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix
```

### Telegram Commands
- `/agent <antigravity|codex|claude>` — switch active coding agent engine (`agy`, `codex exec --json`, or `claude -p --output-format stream-json`)
- `/projects` — list all open VS Code windows & repositories
- `/use <number|name>` — switch active workspace binding for this chat/topic
- `/worktree <task>` — create an isolated `agent/<task>` git worktree and switch to it
- `/context` — attach active VS Code file, selection, and Problems diagnostics to next prompt
- `/new` — start a fresh conversation / thread / session
- `/resume <id>` — resume a specific Antigravity `conversation_id`, Codex `thread_id`, or Claude Code `session_id`
- `/diff` — view `git diff --stat` summary for the active worktree
- `/status` — inspect active engine, session, and pending approvals
- `/stop` — send `SIGINT` to cancel the running agent process
