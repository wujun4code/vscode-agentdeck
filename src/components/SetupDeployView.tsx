import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  generateM1ConfigArtifacts,
  validateM1Setup,
  type GeneratedM1Config,
  type M1SetupFormValues,
  type M1SetupValidationErrors,
} from '../utils/configGenerator';

interface SetupDeployViewProps {
  onDownloadZip: () => void;
}

export function SetupDeployView({ onDownloadZip }: SetupDeployViewProps) {
  const [values, setValues] = useState<M1SetupFormValues>({
    botToken: '',
    allowedUserIdsRaw: '',
    defaultEngine: 'antigravity',
    agyBinaryPath: 'agy',
    codexBinaryPath: 'codex',
    codexSandboxMode: 'workspace-write',
    claudeCodeBinaryPath: 'claude',
    claudePermissionMode: 'acceptEdits',
    worktreeBaseDir: '~/.agentdeck/worktrees',
    editThrottleMs: 1400,
    requireApprovalForShell: true,
  });

  const [errors, setErrors] = useState<M1SetupValidationErrors>({});
  const [artifacts, setArtifacts] = useState<GeneratedM1Config | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateM1Setup(values);
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      setArtifacts(null);
      return;
    }
    setArtifacts(generateM1ConfigArtifacts(values));
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* 3-Step Local Quick Start */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3 分钟部署 M1 到本机 VS Code / Antigravity IDE
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              守护进程零第三方运行依赖（Node 20+ 原生运行），无需公网 IP 或内网穿透。
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            下载 M1 源码包 (.zip)
          </button>
        </div>

        <ol className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          <li className="space-y-1.5">
            <div className="text-xs font-mono font-semibold text-sky-700">01. 下载并确认本机 CLI</div>
            <p className="text-sm text-slate-700 leading-relaxed">
              下载 <span className="font-mono text-xs">agentdeck-m1-vscode.zip</span> 并解压，确认本机已安装 <span className="font-mono text-xs">agy</span>、<span className="font-mono text-xs">codex</span> 或 <span className="font-mono text-xs">claude</span>（Claude Code CLI）中的任意一个或多个。
            </p>
          </li>
          <li className="space-y-1.5">
            <div className="text-xs font-mono font-semibold text-sky-700">02. 填写 Telegram 配置</div>
            <p className="text-sm text-slate-700 leading-relaxed">
              在下方填入 <span className="font-mono text-xs">@BotFather</span> 的 Bot Token 与你自己的数字 User ID（可通过 <span className="font-mono text-xs">@userinfobot</span> 获取），生成配置与初始化命令。
            </p>
          </li>
          <li className="space-y-1.5">
            <div className="text-xs font-mono font-semibold text-sky-700">03. 编译并安装 .vsix</div>
            <p className="text-sm text-slate-700 leading-relaxed">
              运行生成的一键命令，自动编译守护进程、写入白名单并把插件装入 VS Code；重启 IDE 后即可在手机 Telegram 遥控。
            </p>
          </li>
        </ol>
      </div>

      {/* Config Form & Generated Artifacts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-900">生成本机配置与安装命令</h3>

          <div className="space-y-1.5">
            <label htmlFor="cfg-bot-token" className="block text-xs font-medium text-slate-700">
              Telegram Bot Token <span className="text-rose-600">*</span>
            </label>
            <input
              id="cfg-bot-token"
              type="text"
              value={values.botToken}
              onChange={(e) => setValues((v) => ({ ...v, botToken: e.target.value }))}
              placeholder="7123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxx"
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            {errors.botToken && (
              <p role="alert" className="text-xs text-rose-600">
                {errors.botToken}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cfg-user-ids" className="block text-xs font-medium text-slate-700">
              允许访问的 Telegram User ID 白名单 <span className="text-rose-600">*</span>
            </label>
            <input
              id="cfg-user-ids"
              type="text"
              value={values.allowedUserIdsRaw}
              onChange={(e) => setValues((v) => ({ ...v, allowedUserIdsRaw: e.target.value }))}
              placeholder="例如 19842201（多个用英文逗号隔开）"
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            {errors.allowedUserIdsRaw && (
              <p role="alert" className="text-xs text-rose-600">
                {errors.allowedUserIdsRaw}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cfg-default-engine" className="block text-xs font-medium text-slate-700">
              默认编码 Agent 引擎（Telegram 可随时用 /agent 切换）
            </label>
            <select
              id="cfg-default-engine"
              value={values.defaultEngine}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  defaultEngine: e.target.value as M1SetupFormValues['defaultEngine'],
                }))
              }
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="antigravity">Antigravity CLI (agy)</option>
              <option value="codex">OpenAI Codex CLI (codex)</option>
              <option value="claude-code">Claude Code CLI (claude)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cfg-agy-bin" className="block text-xs font-medium text-slate-700">
                Antigravity CLI
              </label>
              <input
                id="cfg-agy-bin"
                type="text"
                value={values.agyBinaryPath}
                onChange={(e) => setValues((v) => ({ ...v, agyBinaryPath: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {errors.agyBinaryPath && (
                <p role="alert" className="text-xs text-rose-600">
                  {errors.agyBinaryPath}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cfg-codex-bin" className="block text-xs font-medium text-slate-700">
                Codex CLI
              </label>
              <input
                id="cfg-codex-bin"
                type="text"
                value={values.codexBinaryPath}
                onChange={(e) => setValues((v) => ({ ...v, codexBinaryPath: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {errors.codexBinaryPath && (
                <p role="alert" className="text-xs text-rose-600">
                  {errors.codexBinaryPath}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cfg-claude-bin" className="block text-xs font-medium text-slate-700">
                Claude Code CLI
              </label>
              <input
                id="cfg-claude-bin"
                type="text"
                value={values.claudeCodeBinaryPath}
                onChange={(e) => setValues((v) => ({ ...v, claudeCodeBinaryPath: e.target.value }))}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {errors.claudeCodeBinaryPath && (
                <p role="alert" className="text-xs text-rose-600">
                  {errors.claudeCodeBinaryPath}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cfg-codex-sandbox" className="block text-xs font-medium text-slate-700">
                Codex 沙箱模式
              </label>
              <select
                id="cfg-codex-sandbox"
                value={values.codexSandboxMode}
                onChange={(e) =>
                  setValues((v) => ({
                    ...v,
                    codexSandboxMode: e.target.value as M1SetupFormValues['codexSandboxMode'],
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="workspace-write">workspace-write</option>
                <option value="read-only">read-only</option>
                <option value="danger-full-access">danger-full-access</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cfg-claude-perm" className="block text-xs font-medium text-slate-700">
                Claude Code 权限模式
              </label>
              <select
                id="cfg-claude-perm"
                value={values.claudePermissionMode}
                onChange={(e) =>
                  setValues((v) => ({
                    ...v,
                    claudePermissionMode: e.target.value as M1SetupFormValues['claudePermissionMode'],
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="acceptEdits">acceptEdits</option>
                <option value="default">default</option>
                <option value="plan">plan</option>
                <option value="dontAsk">dontAsk</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cfg-wt-dir" className="block text-xs font-medium text-slate-700">
              Git Worktree 存放目录
            </label>
            <input
              id="cfg-wt-dir"
              type="text"
              value={values.worktreeBaseDir}
              onChange={(e) => setValues((v) => ({ ...v, worktreeBaseDir: e.target.value }))}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            {errors.worktreeBaseDir && (
              <p role="alert" className="text-xs text-rose-600">
                {errors.worktreeBaseDir}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <label htmlFor="cfg-shell-appr" className="text-xs font-medium text-slate-700">
              Shell 高危命令强制转发审批按钮
            </label>
            <input
              id="cfg-shell-appr"
              type="checkbox"
              checked={values.requireApprovalForShell}
              onChange={(e) =>
                setValues((v) => ({ ...v, requireApprovalForShell: e.target.checked }))
              }
              className="w-4 h-4 accent-sky-600 rounded cursor-pointer"
            />
          </div>

          <button
            type="submit"
            className="w-full px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            生成配置与一键部署命令
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <h3 className="text-sm font-semibold text-slate-900">生成结果</h3>

          {!artifacts ? (
            <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-6">
              在左侧填写你的 Telegram Bot Token 和白名单 User ID 后，点击「生成配置与一键部署命令」。所有密钥仅在当前浏览器本地拼装，不会上传任何服务器。
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-mono font-medium text-slate-700">
                    1. 终端一键编译、初始化并安装 .vsix
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('cmd', artifacts.bootstrapCommand)}
                    className="inline-flex items-center gap-1 text-xs text-sky-700 hover:text-sky-900 cursor-pointer"
                  >
                    {copiedKey === 'cmd' ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {copiedKey === 'cmd' ? '已复制' : '复制命令'}
                  </button>
                </div>
                <pre className="p-3.5 text-xs font-mono bg-slate-900 text-slate-100 rounded-md overflow-x-auto leading-6">
                  {artifacts.bootstrapCommand}
                </pre>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-mono font-medium text-slate-700">
                    2. ~/.agentdeck/config.json
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('cfg', artifacts.daemonConfigJson)}
                    className="inline-flex items-center gap-1 text-xs text-sky-700 hover:text-sky-900 cursor-pointer"
                  >
                    {copiedKey === 'cfg' ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {copiedKey === 'cfg' ? '已复制' : '复制 JSON'}
                  </button>
                </div>
                <pre className="p-3.5 text-xs font-mono bg-slate-50 border border-slate-200 text-slate-800 rounded-md overflow-x-auto leading-6">
                  {artifacts.daemonConfigJson}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
