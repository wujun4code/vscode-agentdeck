# AgentDeck — Multi-Agent & IM Control Plane for VS Code

Orchestrate multiple AI coding agents (**Antigravity CLI**, **OpenAI Codex CLI**, and **Claude Code CLI**) in parallel inside VS Code — with isolated Git Worktrees, native diff review, and remote control via **Telegram**.

## Features

- **Parallel Multi-Agent Orchestration**: Run and switch between Antigravity (`agy`), OpenAI Codex (`codex`), and Claude Code (`claude`) tasks across multiple repositories and VS Code windows.
- **Git Worktree Isolation**: Spin up isolated `agent/<task>` worktrees per task so agents edit code and run tests without touching your active branch.
- **Remote IM Control (Telegram)**: Send prompts, inspect diffs, switch workspaces, and approve/deny high-risk shell commands directly from Telegram — powered by outbound Long Polling (no public IP or tunnel needed).
- **Persistent Local Daemon**: An out-of-process singleton daemon keeps agent sessions and Telegram connections alive even when you switch or close VS Code windows.
- **Native VS Code Integration**: Activity Bar TreeViews for workspaces, worktrees, sessions, and approvals; active editor + Problems diagnostics context injection; and one-click `vscode.diff` review against `HEAD`.

## Prerequisites

1. **Node.js `>= 20.0.0`** and **Git `>= 2.25`**
2. At least one local coding agent CLI installed and authenticated:
   - **Antigravity CLI**: `agy --version`
   - **OpenAI Codex CLI**: `npm i -g @openai/codex && codex login`
   - **Claude Code CLI**: `npm i -g @anthropic-ai/claude-code && claude --version`
3. (Optional for remote IM control) A Telegram Bot Token from `@BotFather` and your numeric Telegram User ID from `@userinfobot`.

## Quick Setup

1. Install **AgentDeck** in VS Code (or Antigravity IDE).
2. Open the Command Palette (`Cmd/Ctrl + Shift + P`) and run:
   **`AgentDeck: Configure Telegram Bot & Whitelist`**
3. Enter your Telegram Bot Token and numeric User ID(s). AgentDeck writes `~/.agentdeck/config.json` (mode `0600`) and automatically starts the local background daemon.
4. Use the **AgentDeck** icon in the Activity Bar or send commands from Telegram:
   - `/agent antigravity` / `/agent codex` / `/agent claude` — switch coding agent engine
   - `/projects` & `/use <name>` — switch active VS Code workspace
   - `/worktree <task>` — create an isolated `agent/<task>` worktree
   - `/context` — attach current VS Code file, selection & diagnostics
   - `/diff` — inspect `git diff --stat`
   - `/status` / `/stop` — check status or cancel a running task

## Security & Privacy

- All code execution happens locally on your machine under your local CLI credentials.
- Telegram access is locked down by a strict numeric User ID whitelist in `~/.agentdeck/config.json`.
- High-risk shell actions can require explicit approval from either Telegram or VS Code before proceeding.
