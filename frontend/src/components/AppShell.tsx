'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  CalendarDays,
  Flame,
  Layers,
  Menu,
  MessageSquareText,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Puzzle,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { EXAMPLE } from '@/lib/v31/types';
import { ExampleNavigation } from '@/components/v31/Navigation';
import { useCopilot } from '@/components/CopilotContext';
import { CreatorProfileDrawer } from '@/components/v3/CreatorProfileDrawer';
import { SettingsModal } from '@/components/v3/SettingsModal';
import { AiCopilotSidebar } from '@/components/v3/AiCopilotSidebar';
import { apiFetch } from '@/lib/api';
import { CanvasGraphDetail, CanvasGraphSummary, platformCodeToCn } from '@/lib/v3Types';

const NAV_ITEMS = [
  { href: '/', label: '创作', icon: Sparkles },
  { href: '/canvas', label: '自由画布', icon: Palette },
  { href: '/discover', label: '灵感与爆款', icon: Flame },
  { href: '/skills', label: '技能', icon: Puzzle },
  { href: '/calendar', label: '发布日历', icon: CalendarDays },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    activeProjectId,
    activeAccountId,
    activeAccount,
    activePlatform,
    canvases,
    refreshCanvases,
    llmStatus,
    agentHealth,
    setProfileDrawerOpen,
    setSettingsModalOpen,
    toast,
  } = useWorkspace();
  const {
    isOpen: copilotOpen,
    openCopilot,
    closeCopilot,
    graphId: activeGraphId,
    loadCanvasSession,
    startNewChat,
  } = useCopilot();

  const [dark, setDark] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [creatingCanvas, setCreatingCanvas] = useState(false);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('ks_theme') : null;
    const isDark = saved === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);

    const savedCollapsed = typeof window !== 'undefined' ? window.localStorage.getItem('ks_sidebar_collapsed') : null;
    if (savedCollapsed === '1') setSidebarCollapsed(true);
  }, []);

  // Auto-open right AI copilot & give maximum viewport width when entering /canvas
  const isCanvasRoute = pathname === '/canvas';
  useEffect(() => {
    if (!EXAMPLE) return;
    const wide = window.matchMedia('(min-width: 1180px)');
    const sync = () => { if (!wide.matches) closeCopilot(); };
    wide.addEventListener('change', sync);
    return () => wide.removeEventListener('change', sync);
  }, [closeCopilot]);

  useEffect(() => {
    if (isCanvasRoute) {
      openCopilot();
      setSidebarCollapsed(true);
    }
  }, [isCanvasRoute, openCopilot]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ks_theme', next ? 'dark' : 'light');
    }
  };

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ks_sidebar_collapsed', next ? '1' : '0');
    }
  };

  const handleQuickNewProject = async () => {
    if (!activeProjectId || creatingCanvas) return;
    setCreatingCanvas(true);
    try {
      const created = await apiFetch<CanvasGraphDetail>(`/api/projects/${activeProjectId}/canvases`, {
        method: 'POST',
        body: JSON.stringify({
          title: `新创作 · ${new Date().toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}`,
          platform: activePlatform,
          account_id: activeAccountId || null,
          nodes: [],
          edges: [],
        }),
      });
      await refreshCanvases();
      startNewChat();
      setMobileNavOpen(false);
      router.push(`/canvas?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '新建画布失败', 'error');
    } finally {
      setCreatingCanvas(false);
    }
  };

  const handleOpenProject = (g: CanvasGraphSummary) => {
    setMobileNavOpen(false);
    void loadCanvasSession(g);
    router.push(`/canvas?id=${encodeURIComponent(g.id)}`);
  };

  const handleDeleteProject = async (e: React.MouseEvent, g: CanvasGraphSummary) => {
    e.stopPropagation();
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/canvases/${g.id}`, { method: 'DELETE' });
      await refreshCanvases();
      toast(`已移除「${g.title}」`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const modelReady = Boolean(llmStatus?.mode === 'llm' || agentHealth?.vault?.has_key);

  const sidebarContent = (isMobile = false) => {
    const compact = !isMobile && sidebarCollapsed;
    return (
      <div className="h-full flex flex-col bg-card/90 dark:bg-[#10121a]/95 backdrop-blur-xl border-r border-border/80 select-none">
        {/* Brand Row */}
        <div className={`h-14 px-3 flex items-center ${compact ? 'justify-center' : 'justify-between'} shrink-0`}>
          {!compact && (
            <Link
              href="/"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center gap-2.5 pl-1 group min-w-0"
            >
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-primary to-indigo-500 text-white flex items-center justify-center shadow-sm transition-transform duration-200 group-hover:scale-105 shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold tracking-tight text-foreground truncate">爆点内核工坊</div>
              </div>
            </Link>
          )}
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="ks-btn-ghost p-1.5 rounded-lg"
              aria-label="关闭侧边栏"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleSidebar}
              className="ks-btn-ghost p-1.5 rounded-lg text-muted-foreground hover:text-foreground"
              title={compact ? '展开侧边栏' : '收起侧边栏'}
              aria-label={compact ? '展开侧边栏' : '收起侧边栏'}
            >
              {compact ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Primary 5 Nav Links */}
        <nav className="px-2.5 pt-1 space-y-1 shrink-0" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                title={compact ? item.label : undefined}
                className={`flex items-center ${
                  compact ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-3 py-2'
                } rounded-xl text-[13px] font-medium transition-all duration-150 ${
                  active
                    ? 'bg-primary/12 text-primary shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.16)]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/75'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!compact && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* My Projects (Historical Canvases / Sessions) */}
        <div className="flex-1 min-h-0 flex flex-col mt-4 pt-3 border-t border-border/70 px-2.5 overflow-hidden">
          {!compact ? (
            <>
              <div className="px-2 pb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">我的项目</span>
                <button
                  type="button"
                  onClick={handleQuickNewProject}
                  disabled={creatingCanvas}
                  className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-primary px-1.5 py-0.5 rounded-md hover:bg-primary/8 transition-colors"
                  title="新建创作画布"
                >
                  <Plus className="w-3.5 h-3.5" /> 新建
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
                {canvases.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleQuickNewProject}
                    className="w-full rounded-xl border border-dashed border-border/80 px-3 py-3 text-left text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors"
                  >
                    还没有保存的画布，点击新建第一条作品
                  </button>
                ) : (
                  canvases.map((g) => {
                    const isCurrent = pathname === '/canvas' && activeGraphId === g.id;
                    return (
                      <div
                        key={g.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenProject(g)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpenProject(g);
                          }
                        }}
                        className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                          isCurrent
                            ? 'bg-secondary text-foreground font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Layers className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <div className="min-w-0">
                            <div className="truncate text-[12px] leading-snug">{g.title}</div>
                            <div className="text-[10px] text-muted-foreground/80 truncate">
                              {platformCodeToCn(g.platform)}
                              {g.shot_count > 0 ? ` · ${g.shot_count} 镜` : ' · 构思中'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => void handleDeleteProject(e, g)}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded text-muted-foreground hover:text-rose-500 transition-opacity shrink-0"
                          title="删除项目"
                          aria-label={`删除 ${g.title}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleQuickNewProject}
                className="w-9 h-9 rounded-xl border border-dashed border-border hover:border-primary/50 flex items-center justify-center text-muted-foreground hover:text-primary transition-colors"
                title="新建创作画布"
                aria-label="新建创作画布"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Bottom-Left User Profile & Settings Area */}
        <div className="p-2.5 border-t border-border/75 space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setProfileDrawerOpen(true);
            }}
            title={compact ? '博主轻档案与偏好' : undefined}
            className={`w-full flex items-center ${
              compact ? 'justify-center py-2' : 'gap-2.5 px-2.5 py-2'
            } rounded-xl hover:bg-secondary/80 transition-colors text-left`}
          >
            <span className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/85 to-indigo-500 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {(activeAccount?.name || '我').slice(0, 1)}
            </span>
            {!compact && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-foreground truncate">
                  {activeAccount?.name || '博主轻档案'}
                </div>
                <div className="text-[10px] text-muted-foreground truncate">
                  {activeAccount?.platform || '抖音'} · 点击编辑偏好
                </div>
              </div>
            )}
          </button>

          <div className={`flex items-center ${compact ? 'flex-col gap-1' : 'gap-1'}`}>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setSettingsModalOpen(true);
              }}
              title="模型与设置"
              className={`${
                compact ? 'w-9 h-9 justify-center' : 'flex-1 justify-between px-2.5 py-1.5'
              } inline-flex items-center rounded-xl text-xs text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors`}
            >
              <span className="flex items-center gap-2">
                <Settings className="w-4 h-4 shrink-0" />
                {!compact && <span>设置</span>}
              </span>
              {!compact && (
                <span
                  className={`w-2 h-2 rounded-full ${modelReady ? 'bg-emerald-500' : 'bg-amber-500'}`}
                  title={modelReady ? '大模型已连接' : '待配置 API Key'}
                />
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-8 rounded-xl inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors shrink-0"
              aria-label={dark ? '切换浅色主题' : '切换深色主题'}
              title={dark ? '切换浅色主题（度加风）' : '切换深色主题（小云雀风）'}
            >
              {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (EXAMPLE) return <div className="v31 flex overflow-hidden">
    <div className="flex flex-col flex-1 min-w-0">
      <ExampleNavigation dark={dark} toggleTheme={toggleTheme}/>
      <main className="v-main flex-1 min-h-0 overflow-y-auto">{children}</main>
    </div>
    <AiCopilotSidebar />
  </div>;

  return (
    <div className="h-screen w-full flex overflow-hidden text-foreground bg-background">
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`hidden lg:block h-full shrink-0 transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[64px]' : 'w-[236px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/50 backdrop-blur-[2px]"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="w-[260px] h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent(true)}
          </div>
        </div>
      )}

      {/* Center Content Column */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden relative">
        {/* Compact Mobile Top Bar (<1024px only) */}
        <div className="lg:hidden h-13 px-3 py-2 border-b border-border/80 bg-card/90 backdrop-blur-md flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="ks-btn-ghost p-1.5 rounded-lg"
            aria-label="打开导航菜单"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link href="/" className="flex items-center gap-2 font-semibold text-sm">
            <Sparkles className="w-4 h-4 text-primary" />
            <span>爆点内核工坊</span>
          </Link>
          <button
            type="button"
            onClick={openCopilot}
            className="ks-btn-soft py-1 px-2.5 text-xs rounded-lg"
          >
            <MessageSquareText className="w-3.5 h-3.5" /> 助手
          </button>
        </div>

        {/* Floating Bottom-Right AI Copilot Summon Pill (when closed on desktop) */}
        {!copilotOpen && (
          <button
            type="button"
            onClick={openCopilot}
            className="hidden lg:inline-flex items-center gap-2 fixed bottom-6 right-6 z-30 px-4 py-2.5 rounded-full border border-border/90 bg-card/95 backdrop-blur-md text-xs font-medium text-foreground shadow-lg hover:border-primary/50 hover:text-primary hover:-translate-y-0.5 transition-all"
            title="展开右侧 AI 创作副驾驶"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>AI 副驾驶</span>
            <span
              className={`w-1.5 h-1.5 rounded-full ${modelReady ? 'bg-emerald-500 ks-pulse-dot' : 'bg-amber-500'}`}
            />
          </button>
        )}

        {/* Main Workspace (full-bleed for /canvas, centered container for other pages) */}
        {isCanvasRoute ? (
          <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {children}
          </main>
        ) : (
          <main className="flex-1 overflow-y-auto">
            <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
              {children}
            </div>
          </main>
        )}
      </div>

      {/* Right Persistent DSH AI Copilot Sidebar */}
      <AiCopilotSidebar />

      {/* Global Light Profile Drawer & Settings Modal */}
      <CreatorProfileDrawer />
      <SettingsModal dark={dark} onToggleTheme={toggleTheme} />
    </div>
  );
}
