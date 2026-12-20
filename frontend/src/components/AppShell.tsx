'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowRight,
  Clapperboard,
  Compass,
  FolderKanban,
  Layers,
  Menu,
  Moon,
  PenTool,
  Radar,
  Settings,
  Sparkles,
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
    llmStatus,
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

  const llmLive = llmStatus?.mode === 'llm';

  return (
    <div className="min-h-screen flex flex-col text-foreground">
      {/* Studio Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-card/85 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-2.5 sm:px-3.5 xl:px-4 2xl:px-6 h-14 flex items-center justify-between gap-1.5 xl:gap-2">
          {/* Brand + Nav */}
          <div className="flex items-center gap-1.5 xl:gap-2.5 shrink-0">
            <button
              type="button"
              className="lg:hidden ks-btn-ghost p-1.5"
              aria-label="打开导航菜单"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <Link href="/" className="flex items-center gap-2 shrink-0 group">
              <span className="w-8 h-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-105">
                <Clapperboard className="w-4 h-4" />
              </span>
              <div className="hidden sm:flex items-baseline gap-1.5">
                <span className="text-[14px] xl:text-[15px] font-semibold tracking-tight whitespace-nowrap">爆点内核工坊</span>
                <span className="hidden 2xl:inline text-[10px] font-mono text-muted-foreground bg-secondary px-1.5 py-0.5 rounded">2.0</span>
              </div>
            </Link>

            <nav className="hidden lg:flex items-center gap-0.5 ml-0.5 xl:ml-1 shrink-0" aria-label="主导航">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1 2xl:gap-1.5 px-1.5 xl:px-2 2xl:px-2.5 py-1.5 rounded-lg text-[11px] xl:text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 ${
                      active
                        ? 'bg-primary/10 text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.18)]'
                        : 'text-muted-foreground hover:text-foreground hover:bg-secondary/80'
                    }`}
                  >
                    <Icon className="hidden xl:inline-block w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Status + Context Capsule */}
          <div className="flex items-center gap-1 sm:gap-1.5 xl:gap-2 shrink-0">
            <Link
              href="/settings"
              className={`ks-badge shrink-0 border transition-all hover:brightness-95 py-1 px-2 sm:px-2.5 ${
                llmLive
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200/90 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200/90 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
              }`}
              title={
                llmLive
                  ? `真模型推理在线：${llmStatus?.provider_label} (${llmStatus?.model_name})${llmStatus?.persisted ? ' · 本地加密持久化' : ''}`
                  : '当前未配置有效模型 API Key，正运行在本地规则模式。点击前往系统设置接入 DeepSeek / OpenAI 等真大模型。'
              }
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  llmLive ? 'bg-emerald-500 ks-pulse-dot' : 'bg-amber-500'
                }`}
              />
              <span className="hidden xl:inline whitespace-nowrap">
                {llmStatus?.badge_text || '本地模板降级中'}
              </span>
            </Link>

            {offlineMode && (
              <span
                className="ks-badge bg-amber-100 text-amber-900 border border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800 py-1 shrink-0"
                title="离线本地模式：不显示实时热榜，全流程使用个人素材与本地规则"
              >
                <WifiOff className="w-3 h-3" />
                <span className="hidden sm:inline">离线模式</span>
              </span>
            )}

            <div className="flex items-center rounded-lg border border-border bg-secondary/45 p-0.5 gap-0.5">
              <select
                aria-label="切换客户项目"
                value={activeProjectId}
                onChange={(e) => setActiveProjectId(e.target.value)}
                className="h-7 rounded-md bg-transparent hover:bg-card/80 focus:bg-card px-1.5 text-[11px] sm:text-xs font-medium text-foreground max-w-[76px] sm:max-w-[96px] xl:max-w-[116px] 2xl:max-w-[152px] focus:outline-none cursor-pointer transition-colors"
              >
                {projects.map((p) => {
                  const displayName = p.is_demo && !p.name.includes('演示') ? `[演示] ${p.name}` : p.name;
                  return (
                    <option key={p.id} value={p.id}>
                      {displayName}
                    </option>
                  );
                })}
              </select>

              <span className="h-4 w-px bg-border/90 shrink-0" aria-hidden="true" />

              <select
                aria-label="切换博主账号"
                value={activeAccountId}
                onChange={(e) => setActiveAccountId(e.target.value)}
                className="h-7 rounded-md bg-transparent hover:bg-card/80 focus:bg-card px-1.5 text-[11px] sm:text-xs font-medium text-foreground max-w-[74px] sm:max-w-[96px] xl:max-w-[118px] 2xl:max-w-[152px] focus:outline-none cursor-pointer transition-colors disabled:opacity-50"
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
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="ks-btn-ghost p-1.5 sm:p-2 rounded-lg shrink-0"
              aria-label={dark ? '切换浅色主题' : '切换深色主题'}
              title={dark ? '切换浅色主题' : '切换深色主题'}
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <nav
            className="lg:hidden border-t border-border bg-card px-4 py-3 grid grid-cols-2 gap-1.5 shadow-lg"
            aria-label="移动端导航"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    active ? 'bg-primary/10 text-primary font-medium' : 'text-foreground hover:bg-secondary'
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

      {/* Subtle Editorial Demo Isolation Strip */}
      {activeProject?.is_demo && (
        <div className="border-b border-border/70 bg-secondary/50 px-4 sm:px-6 py-1.5 text-xs text-muted-foreground">
          <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-card border border-border px-2 py-0.5 text-[10px] font-medium text-foreground whitespace-nowrap shrink-0">
                <Sparkles className="w-3 h-3 text-primary" /> 演示样板间
              </span>
              <span className="leading-snug">当前演示数据已与真实客户项目严格隔离，可放心体验。</span>
            </span>
            <Link
              href="/personas"
              className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
            >
              新建你的真实客户项目 <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}

      {/* Main Workspace Canvas */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-6">
        {children}
      </main>
    </div>
  );
}
