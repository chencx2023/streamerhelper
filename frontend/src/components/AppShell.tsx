'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Compass,
  FolderKanban,
  Layers,
  Menu,
  Moon,
  PenTool,
  Radar,
  Settings,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useWorkspace } from './WorkspaceContext';

const NAV_ITEMS = [
  { href: '/', label: '今日决策', icon: Compass, shortcut: '1' },
  { href: '/radar', label: '机会雷达', icon: Radar, shortcut: '2' },
  { href: '/vault', label: '母题资产', icon: Layers, shortcut: '3' },
  { href: '/personas', label: '人设项目', icon: Users, shortcut: '4' },
  { href: '/studio', label: '创作台', icon: PenTool, shortcut: '5' },
  { href: '/kanban', label: '排期复盘', icon: FolderKanban, shortcut: '6' },
  { href: '/settings', label: '系统设置', icon: Settings, shortcut: '7' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    projects,
    activeProjectId,
    activeProject,
    accounts,
    activeAccountId,
    offlineMode,
    setActiveProjectId,
    setActiveAccountId,
  } = useWorkspace();

  const [dark, setDark] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('ks_theme') : null;
    const isDark = saved === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ks_theme', next ? 'dark' : 'light');
    }
  };

  // Keyboard shortcuts Alt+1..7 to jump between routes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key >= '1' && e.key <= '7') {
        const idx = Number(e.key) - 1;
        if (NAV_ITEMS[idx]) {
          e.preventDefault();
          router.push(NAV_ITEMS[idx].href);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/75">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              className="lg:hidden ks-btn-ghost p-1.5"
              aria-label="打开导航菜单"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight shrink-0">
              <span className="w-7 h-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">
                KS
              </span>
              <span className="hidden sm:inline text-sm">爆点内核工坊</span>
            </Link>

            <nav className="hidden lg:flex items-center gap-1 ml-3" aria-label="主导航">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Context Switchers */}
          <div className="flex items-center gap-2 min-w-0">
            {offlineMode && (
              <span
                className="ks-badge bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 gap-1 shrink-0"
                title="离线本地模式：不显示实时热榜，全流程使用个人素材与本地规则"
              >
                <WifiOff className="w-3 h-3" />
                <span className="hidden sm:inline">离线模式</span>
              </span>
            )}

            <select
              aria-label="切换客户项目"
              value={activeProjectId}
              onChange={(e) => setActiveProjectId(e.target.value)}
              className="ks-input h-8 text-xs max-w-[140px] sm:max-w-[200px] py-0"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.is_demo ? `[演示] ${p.name}` : p.name}
                </option>
              ))}
            </select>

            <select
              aria-label="切换博主账号"
              value={activeAccountId}
              onChange={(e) => setActiveAccountId(e.target.value)}
              className="ks-input h-8 text-xs max-w-[115px] sm:max-w-[165px] py-0"
              disabled={accounts.length === 0}
            >
              {accounts.length === 0 ? (
                <option value="">暂无账号</option>
              ) : (
                accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}（{a.platform}）
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={toggleTheme}
              className="ks-btn-ghost p-1.5 shrink-0"
              aria-label={dark ? '切换浅色主题' : '切换深色主题'}
              title={dark ? '切换浅色主题' : '切换深色主题'}
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <nav className="lg:hidden border-t bg-card px-3 py-2 grid grid-cols-2 gap-1.5" aria-label="移动端导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm ${
                    active ? 'bg-primary/10 text-primary font-medium' : 'text-foreground hover:bg-accent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      {/* Demo Project Isolation Banner */}
      {activeProject?.is_demo && (
        <div className="bg-indigo-50/80 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-900 px-4 py-1.5 text-xs text-indigo-800 dark:text-indigo-200">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              当前位于【独立演示样板间】：内含 18 条三层示例、8 个母题、3 位博主与 2 份逐镜示例。所有演示数据已与真实客户项目严格隔离。
            </span>
            <Link href="/personas" className="underline font-medium">
              新建你的真实客户项目 →
            </Link>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-5">{children}</main>
    </div>
  );
}
