'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Download,
  Loader2,
  Moon,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, FETCH_STATUS_LABELS, LLM_STATUS_LABELS, LLM_STEP_LABELS } from '@/lib/api';

interface LlmSettings {
  provider: string;
  base_url: string;
  model_name: string;
  api_key_masked: string;
  has_key: boolean;
  persisted?: boolean;
  daily_budget_usd: number;
  per_task_budget_usd: number;
  timeout_seconds: number;
}

interface BackupItem {
  filename: string;
  size_bytes: number;
  path: string;
}

interface SourceItem {
  id: string;
  display_name: string;
  platform: string;
  enabled: boolean;
  failure_count: number;
  circuit_open: boolean;
  last_failure_reason: string;
}

interface FetchLogItem {
  id: string;
  source_id: string;
  status: string;
  usable_count: number;
  error_message: string;
  duration_ms: number;
  created_at: string;
}

interface UsageLogItem {
  id: string;
  step_name: string;
  provider: string;
  model_name?: string;
  status: string;
  latency_ms: number;
}

const PROVIDER_PRESETS = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', desc: '推荐 · V3 通用' },
      { id: 'deepseek-flash', desc: 'Flash 极速' },
      { id: 'deepseek-reasoner', desc: 'R1 深度思考' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: [
      { id: 'gpt-4o-mini', desc: '高性价比' },
      { id: 'gpt-4o', desc: '旗舰' },
    ],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    defaultUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    models: [
      { id: 'gemini-2.0-flash', desc: '极速' },
      { id: 'gemini-2.5-flash', desc: '新一代' },
    ],
  },
  {
    id: 'anthropic',
    label: 'Claude',
    defaultUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    models: [
      { id: 'claude-3-5-haiku-latest', desc: '轻量' },
      { id: 'claude-3-5-sonnet-latest', desc: '深度文案' },
    ],
  },
  { id: 'openai_compatible', label: '兼容接口', defaultUrl: '', defaultModel: '', models: [] },
  { id: 'local', label: '本地无密钥', defaultUrl: '', defaultModel: '', models: [] },
];

export function SettingsModal({
  dark,
  onToggleTheme,
}: {
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
    activeProjectId,
    offlineMode,
    refreshWorkspace,
    toast,
  } = useWorkspace();

  const [llm, setLlm] = useState<LlmSettings | null>(null);
  const [provider, setProvider] = useState('deepseek');
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/v1');
  const [modelName, setModelName] = useState('deepseek-chat');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [dailyBudget, setDailyBudget] = useState('2');
  const [taskBudget, setTaskBudget] = useState('0.3');
  const [timeoutSec, setTimeoutSec] = useState('60');
  const [savingLlm, setSavingLlm] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    capabilities?: { text?: boolean; structured?: boolean; streaming?: boolean };
  } | null>(null);

  // Collapsed developer & advanced maintenance accordion
  const [devOpen, setDevOpen] = useState(false);
  const [devLoaded, setDevLoaded] = useState(false);
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [importJsonText, setImportJsonText] = useState('');
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [pollInterval, setPollInterval] = useState('30');
  const [fetchLogs, setFetchLogs] = useState<FetchLogItem[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogItem[]>([]);

  const loadBasicLlm = useCallback(async () => {
    try {
      const l = await apiFetch<LlmSettings>('/api/settings/llm');
      setLlm(l);
      setProvider(l.provider || 'deepseek');
      setBaseUrl(l.base_url || '');
      setModelName(l.model_name || '');
      setDailyBudget(String(l.daily_budget_usd ?? 2));
      setTaskBudget(String(l.per_task_budget_usd ?? 0.3));
      setTimeoutSec(String(l.timeout_seconds ?? 60));
    } catch {
      // ignore
    }
  }, []);

  const loadAdvancedData = useCallback(async () => {
    try {
      const [b, srcList, sched, u] = await Promise.all([
        apiFetch<BackupItem[]>('/api/system/backups').catch(() => []),
        apiFetch<SourceItem[]>('/api/sources').catch(() => []),
        apiFetch<{ poll_interval_minutes: number }>('/api/settings/scheduler').catch(() => ({ poll_interval_minutes: 30 })),
        apiFetch<UsageLogItem[]>('/api/settings/llm/usage').catch(() => []),
      ]);
      setBackups(b);
      setSources(srcList);
      setPollInterval(String(sched.poll_interval_minutes || 30));
      setUsageLogs(u.slice(0, 12));
      if (activeProjectId) {
        const flogs = await apiFetch<FetchLogItem[]>(`/api/projects/${activeProjectId}/radar/fetch-logs`).catch(() => []);
        setFetchLogs(flogs.slice(0, 12));
      }
      setDevLoaded(true);
    } catch {
      // ignore
    }
  }, [activeProjectId]);

  useEffect(() => {
    if (settingsModalOpen) {
      setTestResult(null);
      void loadBasicLlm();
      if (devOpen) void loadAdvancedData();
    }
  }, [settingsModalOpen, devOpen, loadBasicLlm, loadAdvancedData]);

  if (!settingsModalOpen) return null;

  const selectPreset = (nextProv: string) => {
    setProvider(nextProv);
    const preset = PROVIDER_PRESETS.find((p) => p.id === nextProv);
    if (!preset || nextProv === 'local') return;
    if (preset.defaultUrl) setBaseUrl(preset.defaultUrl);
    if (preset.defaultModel) setModelName(preset.defaultModel);
  };

  const persistLlm = async (explicitKey?: string | null) => {
    const keyToSend = explicitKey !== undefined ? explicitKey : apiKeyInput.trim() ? apiKeyInput.trim() : null;
    const res = await apiFetch<LlmSettings>('/api/settings/llm', {
      method: 'PUT',
      body: JSON.stringify({
        provider,
        base_url: baseUrl,
        model_name: modelName,
        api_key: keyToSend,
        daily_budget_usd: Math.max(0.05, Number(dailyBudget) || 2),
        per_task_budget_usd: Math.max(0.01, Number(taskBudget) || 0.3),
        timeout_seconds: Math.max(5, Math.min(180, Number(timeoutSec) || 60)),
      }),
    });
    setApiKeyInput('');
    setLlm(res);
    setProvider(res.provider);
    setBaseUrl(res.base_url);
    setModelName(res.model_name);
    await refreshWorkspace();
    return res;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLlm(true);
    try {
      const res = await persistLlm();
      toast(
        res.has_key ? '模型配置已本地加密保存' : '配置已保存（填入 API Key 后即可使用 AI 助手）',
        res.has_key ? 'success' : 'info'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingLlm(false);
    }
  };

  const handleTest = async () => {
    setTestingLlm(true);
    try {
      if (apiKeyInput.trim() || (llm && (provider !== llm.provider || modelName !== llm.model_name || baseUrl !== llm.base_url))) {
        await persistLlm();
      }
      const res = await apiFetch<NonNullable<typeof testResult>>('/api/settings/llm/test', { method: 'POST' });
      setTestResult(res);
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      toast(err instanceof Error ? err.message : '连接测试失败', 'error');
    } finally {
      setTestingLlm(false);
    }
  };

  const handleClearKey = async () => {
    setSavingLlm(true);
    try {
      await persistLlm('');
      setTestResult(null);
      toast('已清除本地加密保存的 API Key', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '清除失败', 'error');
    } finally {
      setSavingLlm(false);
    }
  };

  const handleToggleOffline = async () => {
    try {
      await apiFetch('/api/settings/offline', {
        method: 'POST',
        body: JSON.stringify({ offline_mode: !offlineMode }),
      });
      await refreshWorkspace();
      toast(!offlineMode ? '已切换至离线模式' : '已切换至在线模式', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '切换失败', 'error');
    }
  };

  const handleExportJson = async () => {
    if (!activeProjectId) return;
    try {
      const data = await apiFetch<Record<string, unknown>>(`/api/projects/${activeProjectId}/export-json`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kernelstudio_${activeProjectId}_redacted.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('已导出项目备份 JSON', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '导出失败', 'error');
    }
  };

  const handleImportJson = async () => {
    if (!importJsonText.trim()) return;
    try {
      const parsed = JSON.parse(importJsonText);
      await apiFetch('/api/projects/import-json', { method: 'POST', body: JSON.stringify(parsed) });
      setImportJsonText('');
      await refreshWorkspace();
      toast('导入成功', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'JSON 导入失败', 'error');
    }
  };

  const handleCreateBackup = async () => {
    try {
      const res = await apiFetch<{ filename: string }>('/api/system/backups?label=manual', { method: 'POST' });
      toast(`已创建数据库快照 ${res.filename}`, 'success');
      void loadAdvancedData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建失败', 'error');
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    try {
      await apiFetch('/api/system/backups/restore', {
        method: 'POST',
        body: JSON.stringify({ filename }),
      });
      await refreshWorkspace();
      toast(`已从 ${filename} 恢复数据库`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '恢复失败', 'error');
    }
  };

  const handleToggleSource = async (src: SourceItem) => {
    try {
      await apiFetch(`/api/sources/${src.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !src.enabled }),
      });
      void loadAdvancedData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleSaveScheduler = async () => {
    try {
      const val = Math.max(5, Math.min(1440, Number(pollInterval) || 30));
      await apiFetch('/api/settings/scheduler', {
        method: 'PUT',
        body: JSON.stringify({ poll_interval_minutes: val }),
      });
      toast(`巡检刷新间隔已更新为每 ${val} 分钟`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新失败', 'error');
    }
  };

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === provider);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      onClick={() => setSettingsModalOpen(false)}
    >
      <div
        className="ks-animate-in w-full max-w-xl max-h-[88vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="设置弹窗"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-border/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-primary/12 text-primary flex items-center justify-center">
              <SettingsIcon className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">AI 模型与外观设置</h2>
              <p className="text-[11px] text-muted-foreground">密钥仅在本地加密保存，绝不明文回显</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(false)}
            className="ks-btn-ghost p-1.5 rounded-lg"
            aria-label="关闭设置"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* Primary Screen: Clean Model & API Key Form */}
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium text-foreground flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-primary" /> 模型提供方
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`ks-badge border ${
                    llm?.has_key && llm.provider !== 'local'
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300'
                      : 'bg-secondary text-muted-foreground border-border'
                  }`}
                >
                  {llm?.has_key ? `已连接 (${llm.api_key_masked})` : '未配置密钥'}
                </span>
                {llm?.has_key && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    disabled={savingLlm}
                    className="p-1 text-muted-foreground hover:text-rose-500 rounded"
                    title="清除已保存密钥"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPreset(p.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs transition-all ${
                    provider === p.id
                      ? 'bg-primary text-primary-foreground border-primary font-medium shadow-sm'
                      : 'bg-secondary/45 text-foreground border-border/80 hover:bg-secondary'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {provider !== 'local' && (
              <>
                <div className="space-y-2">
                  <label className="block text-[11px] text-muted-foreground">模型选择</label>
                  {activePreset && activePreset.models.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activePreset.models.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setModelName(m.id)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] transition-all ${
                            modelName.trim().toLowerCase() === m.id
                              ? 'bg-primary/12 text-primary border-primary/40 font-medium'
                              : 'bg-secondary/40 text-muted-foreground hover:text-foreground border-border/70'
                          }`}
                        >
                          <span className="font-mono">{m.id}</span> · {m.desc}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    placeholder="模型 ID，如 deepseek-chat / deepseek-reasoner"
                    className="ks-input text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] text-muted-foreground">API Key</label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      llm?.has_key
                        ? `已加密保存 ${llm.api_key_masked}（留空保持不变，输入新值覆盖）`
                        : '粘贴你的 sk-... API Key'
                    }
                    autoComplete="off"
                    className="ks-input text-xs font-mono"
                  />
                </div>
              </>
            )}

            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={savingLlm} className="ks-btn-primary flex-1 text-xs py-2.5">
                {savingLlm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                保存配置
              </button>
              <button
                type="button"
                onClick={handleTest}
                disabled={testingLlm}
                className="ks-btn-secondary flex-1 text-xs py-2.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingLlm ? 'animate-spin' : ''}`} />
                {testingLlm ? '测试中...' : '一键测试连接'}
              </button>
            </div>

            {testResult && (
              <div
                className={`rounded-xl border p-3 flex items-start gap-2 ${
                  testResult.ok
                    ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/8 border-rose-500/25 text-rose-700 dark:text-rose-300'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="leading-snug">{testResult.message}</span>
              </div>
            )}
          </form>

          {/* Theme Switch Row */}
          <div className="flex items-center justify-between rounded-xl border border-border/80 bg-secondary/35 px-3.5 py-2.5">
            <div>
              <div className="font-medium text-foreground">界面主题</div>
              <div className="text-[11px] text-muted-foreground">
                {dark ? '暗黑工作室质感（小云雀风）' : '轻盈通透浅色（度加风）'}
              </div>
            </div>
            <button type="button" onClick={onToggleTheme} className="ks-btn-secondary py-1.5 px-3 text-xs">
              {dark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-primary" />}
              {dark ? '切浅色' : '切深色'}
            </button>
          </div>

          {/* Collapsible Developer & Advanced Maintenance Accordion */}
          <div className="rounded-xl border border-border/80 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                const next = !devOpen;
                setDevOpen(next);
                if (next && !devLoaded) void loadAdvancedData();
              }}
              className="w-full px-3.5 py-3 flex items-center justify-between bg-secondary/30 hover:bg-secondary/55 transition-colors text-left"
            >
              <span className="flex items-center gap-2 font-medium text-muted-foreground">
                <Wrench className="w-3.5 h-3.5" />
                开发者与高级维护
                <span className="text-[10px] font-normal opacity-80">（接口地址 / 备份导入 / 数据源开关与日志）</span>
              </span>
              {devOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </button>

            {devOpen && (
              <div className="p-4 space-y-4 border-t border-border/75 bg-background/40">
                {/* Base URL & Budget & Offline */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">高级模型参数 & 离线开关</span>
                    <button type="button" onClick={handleToggleOffline} className="ks-btn-secondary py-1 px-2.5 text-[11px]">
                      {offlineMode ? <WifiOff className="w-3 h-3 text-amber-500" /> : <Wifi className="w-3 h-3 text-emerald-500" />}
                      {offlineMode ? '当前离线（切在线）' : '当前在线（切离线）'}
                    </button>
                  </div>
                  <input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="Base URL，如 https://api.deepseek.com/v1"
                    className="ks-input text-xs font-mono"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-muted-foreground">日预算(USD)</label>
                      <input type="number" step="0.1" value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} className="ks-input text-xs py-1" />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground">单次上限</label>
                      <input type="number" step="0.05" value={taskBudget} onChange={(e) => setTaskBudget(e.target.value)} className="ks-input text-xs py-1" />
                    </div>
                    <div>
                      <label className="text-[10px] text-muted-foreground">超时(秒)</label>
                      <input type="number" value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} className="ks-input text-xs py-1" />
                    </div>
                  </div>
                </div>

                {/* Project JSON Import/Export */}
                <div className="pt-3 border-t border-border/70 space-y-2">
                  <div className="font-medium flex items-center gap-1.5 text-foreground">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary" /> 项目脱敏 JSON 导出与导入
                  </div>
                  <button type="button" onClick={handleExportJson} disabled={!activeProjectId} className="ks-btn-secondary w-full py-1.5 text-[11px]">
                    <Download className="w-3.5 h-3.5" /> 导出当前项目脱敏 JSON
                  </button>
                  <textarea
                    rows={2}
                    value={importJsonText}
                    onChange={(e) => setImportJsonText(e.target.value)}
                    placeholder="粘贴导出 JSON 以导入为新项目..."
                    className="ks-input text-[11px] font-mono"
                  />
                  <button type="button" onClick={handleImportJson} disabled={!importJsonText.trim()} className="ks-btn-secondary w-full py-1.5 text-[11px]">
                    <Upload className="w-3.5 h-3.5" /> 导入项目 JSON
                  </button>
                </div>

                {/* SQLite Snapshots */}
                <div className="pt-3 border-t border-border/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium flex items-center gap-1.5 text-foreground">
                      <Database className="w-3.5 h-3.5 text-primary" /> SQLite 一致性快照 ({backups.length})
                    </span>
                    <button type="button" onClick={handleCreateBackup} className="ks-btn-secondary py-1 px-2.5 text-[11px]">
                      立即备份
                    </button>
                  </div>
                  {backups.slice(0, 4).map((b) => (
                    <div key={b.filename} className="flex items-center justify-between rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px]">
                      <span className="font-mono truncate">{b.filename}</span>
                      <button type="button" onClick={() => handleRestoreBackup(b.filename)} className="text-primary hover:underline shrink-0 ml-2 flex items-center gap-1">
                        <RotateCcw className="w-3 h-3" /> 恢复
                      </button>
                    </div>
                  ))}
                </div>

                {/* Data Sources Toggles */}
                <div className="pt-3 border-t border-border/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium flex items-center gap-1.5 text-foreground">
                      <Radio className="w-3.5 h-3.5 text-primary" /> 热点数据源开关
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        value={pollInterval}
                        onChange={(e) => setPollInterval(e.target.value)}
                        className="ks-input py-0.5 px-2 text-[11px] w-16"
                      />
                      <button type="button" onClick={handleSaveScheduler} className="ks-btn-secondary py-0.5 px-2 text-[11px]">
                        保存间隔(分)
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {sources.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleToggleSource(s)}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] ${
                          s.enabled
                            ? 'bg-card border-border text-foreground'
                            : 'bg-secondary/30 border-border/60 text-muted-foreground line-through'
                        }`}
                      >
                        <span className="truncate">{s.display_name}</span>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${s.enabled ? 'bg-emerald-500' : 'bg-zinc-400'}`} />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Recent Logs */}
                {(fetchLogs.length > 0 || usageLogs.length > 0) && (
                  <div className="pt-3 border-t border-border/70 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                    <div className="space-y-1">
                      <div className="font-medium text-muted-foreground">最近采集记录</div>
                      {fetchLogs.slice(0, 5).map((l) => (
                        <div key={l.id} className="flex justify-between gap-2 text-muted-foreground">
                          <span className="truncate font-mono">{l.source_id}</span>
                          <span>{FETCH_STATUS_LABELS[l.status] || l.status} ({l.usable_count})</span>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1">
                      <div className="font-medium text-muted-foreground">最近模型调用</div>
                      {usageLogs.slice(0, 5).map((u) => (
                        <div key={u.id} className="flex justify-between gap-2 text-muted-foreground">
                          <span className="truncate">{LLM_STEP_LABELS[u.step_name] || u.step_name}</span>
                          <span>{LLM_STATUS_LABELS[u.status] || u.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
