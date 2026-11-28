import { buildZipArchive, type ZipFileEntry } from './zipBuilder';

export type PackageGroup = 'protocol' | 'daemon' | 'vscode-extension' | 'docs-scripts';

export interface M1SourceFile {
  path: string;
  group: PackageGroup;
  language: string;
  content: string;
  lines: number;
}

const rawModules = import.meta.glob<string>(
  [
    '/README.md',
    '/README_M1.md',
    '/LICENSE',
    '/docs/**/*.md',
    '/.github/workflows/*.yml',
    '/packages/protocol/package.json',
    '/packages/protocol/tsconfig.json',
    '/packages/protocol/src/**/*.ts',
    '/packages/daemon/package.json',
    '/packages/daemon/tsconfig.json',
    '/packages/daemon/src/**/*.ts',
    '/packages/vscode-extension/package.json',
    '/packages/vscode-extension/tsconfig.json',
    '/packages/vscode-extension/README.md',
    '/packages/vscode-extension/CHANGELOG.md',
    '/packages/vscode-extension/LICENSE',
    '/packages/vscode-extension/.vscodeignore',
    '/packages/vscode-extension/src/**/*.ts',
    '/scripts/setup-m1.sh',
  ],
  { query: '?raw', import: 'default', eager: true },
);

function detectGroup(filePath: string): PackageGroup {
  if (filePath.startsWith('packages/protocol/')) return 'protocol';
  if (filePath.startsWith('packages/daemon/')) return 'daemon';
  if (filePath.startsWith('packages/vscode-extension/')) return 'vscode-extension';
  return 'docs-scripts';
}

function detectLanguage(filePath: string): string {
  if (filePath.endsWith('.ts')) return 'TypeScript';
  if (filePath.endsWith('.json')) return 'JSON';
  if (filePath.endsWith('.sh')) return 'Shell';
  if (filePath.endsWith('.md')) return 'Markdown';
  if (filePath.endsWith('.yml') || filePath.endsWith('.yaml')) return 'YAML';
  return 'Text';
}

export const M1_SOURCE_FILES: M1SourceFile[] = Object.entries(rawModules)
  .map(([rawPath, content]) => {
    const cleanPath = rawPath.replace(/^\/+/, '');
    return {
      path: cleanPath,
      group: detectGroup(cleanPath),
      language: detectLanguage(cleanPath),
      content,
      lines: content.split('\n').length,
    };
  })
  .sort((a, b) => a.path.localeCompare(b.path));

export function downloadM1BundleZip(filename = 'agentdeck-m1-vscode.zip'): number {
  const entries: ZipFileEntry[] = M1_SOURCE_FILES.map((file) => ({
    path: `agentdeck-m1/${file.path}`,
    content: file.content,
  }));
  const bytes = buildZipArchive(entries);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return bytes.length;
}
