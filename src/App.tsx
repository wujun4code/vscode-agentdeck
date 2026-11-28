import { useState } from 'react';
import { Code2, Download, Menu, RadioTower, SlidersHorizontal, X } from 'lucide-react';
import { CodeExplorerView } from './components/CodeExplorerView';
import { LiveSimulatorView } from './components/LiveSimulatorView';
import { SetupDeployView } from './components/SetupDeployView';
import { M1_SOURCE_FILES, downloadM1BundleZip } from './utils/m1Bundle';

type ActiveSection = 'simulator' | 'setup' | 'code';

const NAV_ITEMS: { id: ActiveSection; label: string; description: string; icon: typeof RadioTower }[] = [
  {
    id: 'simulator',
    label: 'M1 实时联调台',
    description: 'Telegram ↔ Daemon ↔ Antigravity / Codex / Claude',
    icon: RadioTower,
  },
  {
    id: 'setup',
    label: '3 分钟本地部署',
    description: '生成 config.json 与 .vsix 安装命令',
    icon: SlidersHorizontal,
  },
  {
    id: 'code',
    label: 'M1 完整源码',
    description: `${M1_SOURCE_FILES.length} 个源码与构建文件`,
    icon: Code2,
  },
];

const BREADCRUMBS: Record<ActiveSection, string> = {
  simulator: 'AgentDeck / 实时联调台',
  setup: 'AgentDeck / 本地部署配置',
  code: 'AgentDeck / Monorepo 源码',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('simulator');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const handleDownloadBundle = () => {
    const bytes = downloadM1BundleZip();
    const kb = Math.max(1, Math.round(bytes / 1024));
    setDownloadFeedback(`已导出 agentdeck-m1-vscode.zip (${kb} KB)`);
    setTimeout(() => setDownloadFeedback(null), 3500);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            AgentDeck
          </span>
        </div>

        <nav aria-label="主导航" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-md transition-colors flex items-start gap-2.5 cursor-pointer ${
                  active
                    ? 'bg-sky-50 text-sky-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium leading-tight">{item.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">{item.description}</div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">支持能力范围</div>
          <div>Antigravity · Codex · Claude Code</div>
          <div>Telegram · Daemon · Git Worktree</div>
          <div>VS Code TreeView · Native Diff</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white border-r border-slate-200 flex flex-col z-50">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-bold text-slate-900">AgentDeck</span>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="移动端导航" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-md flex items-center gap-2.5 ${
                      active ? 'bg-sky-50 text-sky-900 font-medium' : 'text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="text-sm">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 truncate">
              {BREADCRUMBS[activeSection]}
            </h1>
            {downloadFeedback && (
              <span className="hidden sm:inline text-xs font-medium text-emerald-700 whitespace-nowrap">
                {downloadFeedback}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleDownloadBundle}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            下载 M1 完整包 (.zip)
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {activeSection === 'simulator' && <LiveSimulatorView />}
          {activeSection === 'setup' && <SetupDeployView onDownloadZip={handleDownloadBundle} />}
          {activeSection === 'code' && <CodeExplorerView />}
        </main>
      </div>
    </div>
  );
}
