#!/usr/bin/env bash
set -euo pipefail

echo "==> 1/2 Bundling @agentdeck/daemon (single-file Node 20+ ESM)"
npx --yes esbuild packages/daemon/src/index.ts \
  --bundle \
  --platform=node \
  --format=esm \
  --outfile=packages/daemon/dist/index.mjs

mkdir -p packages/vscode-extension/daemon
cp packages/daemon/dist/index.mjs packages/vscode-extension/daemon/index.mjs

echo "==> 2/2 Bundling self-contained VS Code Extension (.vsix)"
(
  cd packages/vscode-extension
  npx --yes esbuild src/extension.ts \
    --bundle \
    --platform=node \
    --format=cjs \
    --external:vscode \
    --outfile=dist/extension.js
  npx --yes @vscode/vsce package --no-dependencies --out agentdeck-vscode-0.1.0.vsix
)

echo ""
echo "Done! Next steps:"
echo "  1. Configure Telegram: node packages/daemon/dist/index.mjs init \"<BOT_TOKEN>\" \"<USER_ID>\""
echo "  2. Install extension:  code --install-extension packages/vscode-extension/agentdeck-vscode-0.1.0.vsix"
