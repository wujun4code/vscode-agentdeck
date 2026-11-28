# Changelog

All notable changes to **AgentDeck** will be documented in this file.

## [0.1.0] - 2026-11-27

### Added
- Persistent out-of-process local daemon (`@agentdeck/daemon`) with zero external runtime dependencies on Node.js 20+.
- Multi-agent orchestration supporting **Antigravity CLI (`agy`)**, **OpenAI Codex CLI (`codex exec --json`)**, and **Claude Code CLI (`claude -p --output-format stream-json --verbose`)** with full multi-turn conversation/session persistence.
- Remote IM control gateway via **Telegram Bot API Long Polling** (no public IP or webhook server required) with strict numeric User ID allowlist.
- Isolated **Git Worktree** management (`agent/<task>`) so parallel coding agents never conflict on your working directory.
- VS Code Activity Bar views (`Workspaces & Worktrees`, `Agent Sessions`, `Pending Approvals`), bidirectional approval sync, active editor + Problems context injection, and native `vscode.diff` review against Git `HEAD`.
