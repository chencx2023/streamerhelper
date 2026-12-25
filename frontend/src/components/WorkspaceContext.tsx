'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { EXAMPLE, PROJECT } from '@/lib/v31/types';
import { exampleAccounts, exampleProject } from '@/lib/v31/samples';
import { accountKey } from '@/lib/v31/local';
import {
  AgentHealthInfo,
  AgentSkillItem,
  CanvasGraphSummary,
  CreatorMemoryResponse,
  PlatformCode,
  cnToPlatformCode,
} from '@/lib/v3Types';

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  client_label: string;
  is_demo: boolean;
  archived: boolean;
  account_count?: number;
}

export interface AccountItem {
  id: string;
  project_id: string;
  name: string;
  platform: string;
  handle: string;
  followers_count?: number | null;
  target_audience: string;
  value_promise: string;
  available_resources: string;
  today_time_minutes: number;
  primary_goal: string;
  help_requests?: string[];
  pending_assumptions?: string[];
  background?: string;
  audience_situation?: string;
  expertise_boundary?: string;
  monetization_path?: string;
  attract_who?: string;
  avoid_who?: string;
  platforms?: string[];
  weekly_capacity: number;
  camera_privacy_limits: string;
  equipment_budget?: string;
  creator_archetype?: string;
  liked_drafts?: string[];
  disliked_drafts?: string[];
  extracted_style?: {
    avg_sentence_chars?: number;
    preferred_rhythm?: string;
    liked_patterns?: string[];
    disliked_anti_examples?: string[];
    confirmed?: boolean;
  };
  style_empathy: number;
  style_sharpness: number;
  style_absurdity: number;
  style_reflection: number;
  style_practicality: number;
}

interface ToastMsg {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface LlmStatusInfo {
  mode: 'llm' | 'local_rules';
  provider: string;
  provider_label: string;
  model_name: string;
  has_key: boolean;
  persisted: boolean;
  badge_text: string;
}

interface WorkspaceContextValue {
  projects: ProjectItem[];
  activeProjectId: string;
  activeProject: ProjectItem | null;
  accounts: AccountItem[];
  activeAccountId: string;
  activeAccount: AccountItem | null;
  activePlatform: PlatformCode;
  setActivePlatform: (p: PlatformCode) => void;
  canvases: CanvasGraphSummary[];
  refreshCanvases: (pidOverride?: string) => Promise<void>;
  agentHealth: AgentHealthInfo | null;
  skills: AgentSkillItem[];
  creatorMemory: CreatorMemoryResponse | null;
  refreshCreatorMemory: (pidOverride?: string, accOverride?: string) => Promise<void>;
  offlineMode: boolean;
  llmStatus: LlmStatusInfo | null;
  loadingContext: boolean;
  profileDrawerOpen: boolean;
  setProfileDrawerOpen: (open: boolean) => void;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (open: boolean) => void;
  setActiveProjectId: (id: string) => void;
  setActiveAccountId: (id: string) => void;
  refreshWorkspace: () => Promise<void>;
  toast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<string>('');
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [activeAccountId, setActiveAccountIdState] = useState<string>('');
  const [activePlatform, setActivePlatformState] = useState<PlatformCode>('douyin');
  const [canvases, setCanvases] = useState<CanvasGraphSummary[]>([]);
  const [agentHealth, setAgentHealth] = useState<AgentHealthInfo | null>(null);
  const [skills, setSkills] = useState<AgentSkillItem[]>([]);
  const [creatorMemory, setCreatorMemory] = useState<CreatorMemoryResponse | null>(null);
  const [offlineMode, setOfflineMode] = useState<boolean>(false);
  const [llmStatus, setLlmStatus] = useState<LlmStatusInfo | null>(null);
  const [loadingContext, setLoadingContext] = useState<boolean>(true);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const toast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-1), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const setActivePlatform = useCallback((p: PlatformCode) => {
    setActivePlatformState(p);
    if (EXAMPLE) return;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ks_active_platform', p);
    }
  }, []);

  useEffect(() => {
    if (EXAMPLE) return;
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('ks_active_platform') as PlatformCode | null;
      if (saved === 'douyin' || saved === 'xiaohongshu' || saved === 'bilibili') {
        setActivePlatformState(saved);
      }
    }
  }, []);

  const refreshCanvases = useCallback(
    async (pidOverride?: string) => {
      if (EXAMPLE) return;
      const pid = pidOverride ?? activeProjectId;
      if (!pid) {
        setCanvases([]);
        return;
      }
      try {
        const list = await apiFetch<CanvasGraphSummary[]>(`/api/projects/${pid}/canvases`);
        setCanvases(list);
      } catch {
        setCanvases([]);
      }
    },
    [activeProjectId]
  );

  const refreshCreatorMemory = useCallback(
    async (pidOverride?: string, accOverride?: string) => {
      if (EXAMPLE) return;
      const pid = pidOverride ?? activeProjectId;
      const aid = accOverride ?? activeAccountId;
      if (!pid) {
        setCreatorMemory(null);
        return;
      }
      try {
        const qs = aid ? `?account_id=${encodeURIComponent(aid)}` : '';
        const mem = await apiFetch<CreatorMemoryResponse>(`/api/projects/${pid}/creator-memory${qs}`);
        setCreatorMemory(mem);
      } catch {
        setCreatorMemory(null);
      }
    },
    [activeProjectId, activeAccountId]
  );

  const loadAccountsAndProjectData = useCallback(
    async (pid: string) => {
      if (!pid) {
        setAccounts([]);
        setActiveAccountIdState('');
        setCanvases([]);
        setCreatorMemory(null);
        return;
      }
      try {
        const [list, canvasList] = await Promise.all([
          apiFetch<AccountItem[]>(`/api/projects/${pid}/accounts`),
          apiFetch<CanvasGraphSummary[]>(`/api/projects/${pid}/canvases`).catch(() => [] as CanvasGraphSummary[]),
        ]);
        setAccounts(list);
        setCanvases(canvasList);
        const savedAcc = typeof window !== 'undefined' ? window.localStorage.getItem(`ks_acc_${pid}`) : '';
        const valid = list.find((a) => a.id === savedAcc) || list[0];
        const nextAccId = valid ? valid.id : '';
        setActiveAccountIdState(nextAccId);
        if (valid && typeof window !== 'undefined' && !window.localStorage.getItem('ks_active_platform')) {
          setActivePlatformState(cnToPlatformCode(valid.platform));
        }
        await refreshCreatorMemory(pid, nextAccId);
      } catch {
        setAccounts([]);
        setActiveAccountIdState('');
        setCanvases([]);
      }
    },
    [refreshCreatorMemory]
  );

  const refreshWorkspace = useCallback(async () => {
    setLoadingContext(true);
    try {
      if (EXAMPLE) {
        setProjects([exampleProject]);
        setActiveProjectIdState(PROJECT);
        setAccounts(exampleAccounts);
        setActiveAccountIdState(exampleAccounts[0].id);
        const saved = window.localStorage.getItem(accountKey);
        if (saved && exampleAccounts.some(a => a.id === saved)) setActiveAccountIdState(saved);
        return;
      }
      const [projs, health, agHealth, skillResp] = await Promise.all([
        apiFetch<ProjectItem[]>('/api/projects'),
        apiFetch<{ offline_mode: boolean; llm_status?: LlmStatusInfo }>('/api/health'),
        apiFetch<AgentHealthInfo>('/api/agent/health').catch(() => null),
        apiFetch<{ skills?: AgentSkillItem[] }>('/api/agent/skills').catch(() => ({ skills: [] })),
      ]);
      setProjects(projs);
      setOfflineMode(Boolean(health.offline_mode));
      setLlmStatus(health.llm_status || null);
      setAgentHealth(agHealth);
      setSkills(skillResp?.skills || []);

      const savedProj = typeof window !== 'undefined' ? window.localStorage.getItem('ks_active_project') : '';
      const picked = projs.find((p) => p.id === savedProj) || projs[0];
      if (picked) {
        setActiveProjectIdState(picked.id);
        await loadAccountsAndProjectData(picked.id);
      } else {
        setActiveProjectIdState('');
        setAccounts([]);
        setCanvases([]);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '无法连接本地服务', 'error');
    } finally {
      setLoadingContext(false);
    }
  }, [loadAccountsAndProjectData, toast]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const setActiveProjectId = useCallback(
    (id: string) => {
      if (EXAMPLE) return;
      setActiveProjectIdState(id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ks_active_project', id);
      }
      void loadAccountsAndProjectData(id);
    },
    [loadAccountsAndProjectData]
  );

  const setActiveAccountId = useCallback(
    (id: string) => {
      if (EXAMPLE) {
        if (!exampleAccounts.some(a => a.id === id)) return;
        window.localStorage.setItem(accountKey, id);
        setActiveAccountIdState(id);
        return;
      }
      setActiveAccountIdState(id);
      if (typeof window !== 'undefined' && activeProjectId) {
        window.localStorage.setItem(`ks_acc_${activeProjectId}`, id);
      }
      void refreshCreatorMemory(activeProjectId, id);
    },
    [activeProjectId, refreshCreatorMemory]
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const activeAccount = accounts.find((a) => a.id === activeAccountId) || null;

  return (
    <WorkspaceContext.Provider
      value={{
        projects,
        activeProjectId,
        activeProject,
        accounts,
        activeAccountId,
        activeAccount,
        activePlatform,
        setActivePlatform,
        canvases,
        refreshCanvases,
        agentHealth,
        skills,
        creatorMemory,
        refreshCreatorMemory,
        offlineMode,
        llmStatus,
        loadingContext,
        profileDrawerOpen,
        setProfileDrawerOpen,
        settingsModalOpen,
        setSettingsModalOpen,
        setActiveProjectId,
        setActiveAccountId,
        refreshWorkspace,
        toast,
      }}
    >
      {children}
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 max-w-md pointer-events-none" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`ks-animate-in pointer-events-auto rounded-xl border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md flex items-center gap-2 ${
              t.tone === 'error'
                ? 'bg-rose-50/95 border-rose-200 text-rose-900 dark:bg-rose-950/95 dark:border-rose-800 dark:text-rose-100'
                : t.tone === 'success'
                ? 'bg-emerald-50/95 border-emerald-200 text-emerald-900 dark:bg-emerald-950/95 dark:border-emerald-800 dark:text-emerald-100'
                : 'bg-card/95 border-border text-foreground'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                t.tone === 'error' ? 'bg-rose-500' : t.tone === 'success' ? 'bg-emerald-500' : 'bg-primary'
              }`}
            />
            <span className="leading-snug">{t.text}</span>
          </div>
        ))}
      </div>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
