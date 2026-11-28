# 发布 AgentDeck 到 VS Code Marketplace 完整指南

本指南手把手教你把 `packages/vscode-extension` 打包并发布到官方 **Visual Studio Code Marketplace**（以及可选的 **Open VSX**，供 Cursor / Windsurf / Antigravity IDE / VSCodium 用户一键安装）。

> **为什么其他用户安装后可以直接用？**
> `packages/vscode-extension/package.json` 的 `vscode:prepublish` 脚本已经配置为自动把 `packages/daemon` 编译并内嵌到 `packages/vscode-extension/daemon/index.mjs`。因此发布上去的 `.vsix` 是完全**自包含（Self-Contained）**的，用户从商店点击 **Install** 后即可自动拉起本地守护进程，无需克隆源码。

---

## 第一步：注册 Publisher（发布者身份）

VS Code Marketplace 通过 **Azure DevOps** 管理发布者与访问令牌（PAT）。

1. 使用你的 Microsoft 账号（或 GitHub 账号）登录 [Azure DevOps](https://dev.azure.com/)，如果还没有组织（Organization），按提示新建一个免费组织即可。
2. 创建 **Personal Access Token (PAT)**：
   - 点击右上角 **User Settings（人形加齿轮图标）→ Personal access tokens → + New Token**。
   - **Name**：填 `vsce-agentdeck`（任意易记名称）。
   - **Organization**：**务必选择 `All accessible organizations`**（非常关键，选单组织会报错 401）。
   - **Expiration**：按需选择（例如 90 天或 1 年）。
   - **Scopes**：点击底部 **Show all scopes**，找到 **Marketplace**，勾选 **`Manage`**。
   - 点击 **Create**，**立即复制保存生成的 PAT**（关闭页面后无法再次查看）。
3. 创建 **Publisher**：
   - 打开 [Visual Studio Marketplace 管理后台](https://marketplace.visualstudio.com/manage)。
   - 点击 **Create publisher**。
   - 填写唯一的 **Publisher ID**（例如 `wujun-dev` 或 `agentdeck-labs`，只能包含小写字母、数字和连字符）与显示名称 **Display Name**。

---

## 第二步：修改插件清单中的 Publisher 与仓库地址

打开 `/packages/vscode-extension/package.json`，将以下两处改为你自己的真实信息：

```json
{
  "name": "agentdeck-vscode",
  "displayName": "AgentDeck — Multi-Agent & IM Control Plane",
  "publisher": "<替换为你在第一步创建的 Publisher ID>",
  "repository": {
    "type": "git",
    "url": "https://github.com/<你的GitHub用户名>/<你的仓库名>.git"
  },
  "homepage": "https://github.com/<你的GitHub用户名>/<你的仓库名>#readme",
  "bugs": {
    "url": "https://github.com/<你的GitHub用户名>/<你的仓库名>/issues"
  }
}
```

> **提示**：检查 `packages/vscode-extension/media/icon.png`、`README.md`、`CHANGELOG.md`、`LICENSE` 是否存在——本仓库已为你全部准备好。

---

## 第三步：本地打包与自检（强烈建议先验证）

在项目根目录或 `packages/vscode-extension` 目录执行：

```bash
cd packages/vscode-extension

# 1. 编译插件代码 + 内嵌守护进程（自动触发 build:extension 和 build:daemon）
npm run vscode:prepublish

# 2. 查看最终会打进 .vsix 的文件清单（确认 dist/extension.js 和 daemon/index.mjs 都在里面，且没有多余源码）
npx @vscode/vsce ls

# 3. 本地打包生成 .vsix 测试
npx @vscode/vsce package --no-dependencies
```

检查输出：
- `npx @vscode/vsce ls` 应当只包含 `package.json`、`README.md`、`CHANGELOG.md`、`LICENSE`、`media/icon.png`、`dist/extension.js`、`daemon/index.mjs` 等精简文件（总大小约 100KB 左右）。
- 可先用 `code --install-extension agentdeck-vscode-0.1.0.vsix` 在自己电脑上实测无误后再发布。

---

## 第四步：正式发布到 VS Code Marketplace

```bash
cd packages/vscode-extension

# 1. 登录你的 Publisher（提示时粘贴第一步保存的 Azure DevOps PAT）
npx @vscode/vsce login <你的 Publisher ID>

# 2. 正式发布当前版本（0.1.0）
npx @vscode/vsce publish --no-dependencies
```

发布成功后：
- 等待 **2～5 分钟** 微软后端扫描与索引完成。
- 访问 `https://marketplace.visualstudio.com/items?itemName=<你的PublisherID>.agentdeck-vscode` 即可看到你的插件主页。
- 全球所有 VS Code 用户现在都可以直接在扩展商店搜索 **AgentDeck** 一键安装！

### 后续更新版本

```bash
# 修订号 +1 (0.1.0 -> 0.1.1) 并自动发布
npx @vscode/vsce publish patch --no-dependencies

# 次版本号 +1 (0.1.0 -> 0.2.0) 并自动发布
npx @vscode/vsce publish minor --no-dependencies
```

---

## 第五步（可选）：同步发布到 Open VSX（支持 Cursor / Windsurf / Antigravity IDE）

Cursor、Windsurf、Antigravity IDE、VSCodium 等基于 VS Code 的编辑器默认使用 **Open VSX Registry**。如果你想让这些编辑器的用户也能在应用商店直接搜到 AgentDeck：

1. 使用 GitHub 账号登录 [open-vsx.org](https://open-vsx.org/)，签署 Publisher Agreement，并在 Settings → Access Tokens 生成一个 Token。
2. 创建与你 `package.json` 一致的 namespace，然后执行：
   ```bash
   cd packages/vscode-extension
   npx ovsx create-namespace <你的 Publisher ID> -p <你的 Open VSX Token>
   npx ovsx publish --no-dependencies -p <你的 Open VSX Token>
   ```

---

## 第六步（推荐）：使用 GitHub Actions 自动发布

仓库已内置工作流文件 `.github/workflows/publish-extension.yml`。配置方法：

1. 打开你的 GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**。
2. 添加 Secret：
   - Name: `VSCE_PAT`
   - Secret: 粘贴第一步创建的 Azure DevOps PAT
   - （可选）如需同时发布 Open VSX，再添加一个 `OVSX_PAT`。
3. 以后每次更新 `packages/vscode-extension/package.json` 版本号并打 Tag 推送，GitHub Actions 就会自动构建 `.vsix`、发布到 VS Code Marketplace 并创建 GitHub Release：
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
