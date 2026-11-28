import { useMemo, useState } from 'react';
import { Check, Copy, FileCode2, Search } from 'lucide-react';
import { M1_SOURCE_FILES, type PackageGroup } from '../utils/m1Bundle';

const GROUP_TABS: { id: 'all' | PackageGroup; label: string }[] = [
  { id: 'all', label: '全部文件' },
  { id: 'protocol', label: 'protocol' },
  { id: 'daemon', label: 'daemon' },
  { id: 'vscode-extension', label: 'vscode-extension' },
  { id: 'docs-scripts', label: '脚本与文档' },
];

export function CodeExplorerView() {
  const [group, setGroup] = useState<'all' | PackageGroup>('all');
  const [query, setQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState(
    M1_SOURCE_FILES.find((f) => f.path.includes('orchestrator.ts'))?.path ??
      M1_SOURCE_FILES[0]?.path ??
      '',
  );
  const [copied, setCopied] = useState(false);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return M1_SOURCE_FILES.filter((file) => {
      if (group !== 'all' && file.group !== group) return false;
      if (q && !file.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [group, query]);

  const activeFile =
    filteredFiles.find((f) => f.path === selectedPath) ??
    M1_SOURCE_FILES.find((f) => f.path === selectedPath) ??
    filteredFiles[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[620px] max-h-[720px]">
      {/* File Tree Left Pane */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <div className="p-3.5 border-b border-slate-200 space-y-2.5">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="code-search-input" className="sr-only">
              筛选 M1 源码文件
            </label>
            <input
              id="code-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选文件名..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {GROUP_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setGroup(tab.id)}
                className={`px-2 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  group === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredFiles.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">没有匹配的源码文件。</div>
          ) : (
            filteredFiles.map((file) => {
              const isSelected = activeFile?.path === file.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-sky-50 text-sky-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2
                      className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-sky-600' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-mono truncate">{file.path}</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                    {file.lines}L
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Code Viewer Right Pane */}
      <div className="lg:col-span-8 flex flex-col min-w-0">
        {activeFile ? (
          <>
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                  {activeFile.path}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {activeFile.language} · {activeFile.lines} 行
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copied ? '已复制' : '复制文件'}
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-4 text-xs font-mono leading-6 text-slate-800 bg-white">
              {activeFile.content}
            </pre>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
            选择一个文件查看源码
          </div>
        )}
      </div>
    </div>
  );
}
