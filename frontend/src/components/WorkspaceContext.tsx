'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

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
  offlineMode: boolean;
  llmStatus: LlmStatusInfo | null;
  loadingContext: boolean;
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
  const [offlineMode, setOfflineMode] = useState<boolean>(false);
  const [llmStatus, setLlmStatus] = useState<LlmStatusInfo | null>(null);
  const [loadingContext, setLoadingContext] = useState<boolean>(true);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const toast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const loadAccounts = useCallback(async (pid: string) => {
    if (!pid) {
      setAccounts([]);
      setActiveAccountIdState('');
      return;
    }
    try {
      const list = await apiFetch<AccountItem[]>(`/api/projects/${pid}/accounts`);
      setAccounts(list);
      const savedAcc = typeof window !== 'undefined' ? window.localStorage.getItem(`ks_acc_${pid}`) : '';
      const valid = list.find((a) => a.id === savedAcc) || list[0];
      setActiveAccountIdState(valid ? valid.id : '');
    } catch {
      setAccounts([]);
      setActiveAccountIdState('');
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setLoadingContext(true);
    try {
      const [projs, health] = await Promise.all([
        apiFetch<ProjectItem[]>('/api/projects'),
        apiFetch<{ offline_mode: boolean; llm_status?: LlmStatusInfo }>('/api/health'),
      ]);
      setProjects(projs);
      setOfflineMode(Boolean(health.offline_mode));
      setLlmStatus(health.llm_status || null);

      const savedProj = typeof window !== 'undefined' ? window.localStorage.getItem('ks_active_project') : '';
      const picked = projs.find((p) => p.id === savedProj) || projs[0];
      if (picked) {
        setActiveProjectIdState(picked.id);
        await loadAccounts(picked.id);
      } else {
        setActiveProjectIdState('');
        setAccounts([]);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '无法连接本地后端服务', 'error');
    } finally {
      setLoadingContext(false);
    }
  }, [loadAccounts, toast]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const setActiveProjectId = useCallback(
    (id: string) => {
      setActiveProjectIdState(id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ks_active_project', id);
      }
      void loadAccounts(id);
    },
    [loadAccounts]
  );

  const setActiveAccountId = useCallback(
    (id: string) => {
      setActiveAccountIdState(id);
      if (typeof window !== 'undefined' && activeProjectId) {
        window.localStorage.setItem(`ks_acc_${activeProjectId}`, id);
      }
    },
    [activeProjectId]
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
        offlineMode,
        llmStatus,
        loadingContext,
        setActiveProjectId,
        setActiveAccountId,
        refreshWorkspace,
        toast,
      }}
    >
      {children}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`ks-animate-in rounded-xl border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md flex items-center gap-2 ${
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
