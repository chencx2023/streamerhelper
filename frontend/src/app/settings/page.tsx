'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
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
  capabilities: {
    text?: boolean;
    structured?: boolean;
    streaming?: boolean;
    mode?: string;
    errors?: Record<string, string>;
  };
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
  board_type: string;
  adapter_type: string;
  capabilities: string[];
  license_note: string;
  auth_conditions: string;
  enabled: boolean;
  rate_limit_seconds?: number;
  timeout_seconds?: number;
  last_success_at: string | null;
  upstream_updated_at: string | null;
  cache_age_seconds: number | null;
  failure_count: number;
  circuit_open: boolean;
  last_failure_reason: string;
  available_fields: string[];
}

interface FetchLogItem {
  id: string;
  source_id: string;
  status: string;
  raw_count: number;
  dedup_count: number;
  usable_count: number;
  error_message: string;
  duration_ms: number;
  created_at: string;
}

const PROVIDER_PRESETS: Array<{
  id: string;
  label: string;
  defaultUrl: string;
  defaultModel: string;
  models: Array<{ id: string; desc: string }>;
}> = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', desc: '推荐 · V3 通用' },
      { id: 'deepseek-flash', desc: 'Flash 极速版' },
      { id: 'deepseek-reasoner', desc: 'R1 深度推理' },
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
  {
    id: 'openai_compatible',
    label: 'OpenAI 兼容',
    defaultUrl: '',
    defaultModel: '',
    models: [],
  },
  {
    id: 'local',
    label: '本地无密钥',
    defaultUrl: '',
    defaultModel: '',
    models: [],
  },
];

function inferProviderFromText(url: string, model: string, apiKey = ''): string {
  const urlLow = url.trim().toLowerCase();
  const modelLow = model.trim().toLowerCase();
  if (urlLow) {
    if (urlLow.includes('deepseek')) return 'deepseek';
    if (urlLow.includes('generativelanguage')) return 'gemini';
    if (urlLow.includes('anthropic')) return 'anthropic';
    if (urlLow.includes('openai.com')) return 'openai';
    return 'openai_compatible';
  }
  if (modelLow) {
    if (modelLow.includes('deepseek')) return 'deepseek';
    if (modelLow.includes('gemini')) return 'gemini';
    if (modelLow.includes('claude')) return 'anthropic';
    if (
      modelLow.startsWith('gpt-') ||
      modelLow.startsWith('o1') ||
      modelLow.startsWith('o3') ||
      modelLow.startsWith('o4')
    ) {
      return 'openai';
    }
    return 'openai_compatible';
  }
  const cleanKey = apiKey.trim();
  if (cleanKey.startsWith('sk-ant-')) return 'anthropic';
  if (cleanKey.startsWith('AIza')) return 'gemini';
  return 'deepseek';
}

export default function SettingsPage() {
  const { activeProjectId, offlineMode, refreshWorkspace, toast } = useWorkspace();

  const [llm, setLlm] = useState<LlmSettings | null>(null);
  const [provider, setProvider] = useState('local');
  const [baseUrl, setBaseUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [dailyBudget, setDailyBudget] = useState('2');
  const [taskBudget, setTaskBudget] = useState('0.3');
  const [timeoutSec, setTimeoutSec] = useState('60');
  const [testingLlm, setTestingLlm] = useState(false);
  const [savingLlm, setSavingLlm] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    capabilities: { text?: boolean; structured?: boolean; streaming?: boolean; errors?: Record<string, string> };
  } | null>(null);
  const [usageLogs, setUsageLogs] = useState<
    Array<{
      id: string;
      step_name: string;
      provider: string;
      model_name?: string;
      status: string;
      fallback_scope: string;
      latency_ms: number;
      estimated_cost_usd?: number;
    }>
  >([]);

  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [importJsonText, setImportJsonText] = useState('');

  // Data Sources & Scheduler & Fetch Logs
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [pollInterval, setPollInterval] = useState('30');
  const [fetchLogs, setFetchLogs] = useState<FetchLogItem[]>([]);
  const [onlyFailedLogs, setOnlyFailedLogs] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const [l, u, b, srcList, sched] = await Promise.all([
        apiFetch<LlmSettings>('/api/settings/llm'),
        apiFetch<typeof usageLogs>('/api/settings/llm/usage'),
        apiFetch<BackupItem[]>('/api/system/backups'),
        apiFetch<SourceItem[]>('/api/sources'),
        apiFetch<{ poll_interval_minutes: number }>('/api/settings/scheduler'),
      ]);
      setLlm(l);
      setProvider(l.provider);
      setBaseUrl(l.base_url);
      setModelName(l.model_name);
      setDailyBudget(String(l.daily_budget_usd));
      setTaskBudget(String(l.per_task_budget_usd));
      setTimeoutSec(String(l.timeout_seconds || 60));
      setUsageLogs(u);
      setBackups(b);
      setSources(srcList);
      setPollInterval(String(sched.poll_interval_minutes || 30));
      if (activeProjectId) {
        const flogs = await apiFetch<FetchLogItem[]>(`/api/projects/${activeProjectId}/radar/fetch-logs`);
        setFetchLogs(flogs);
      } else {
        setFetchLogs([]);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载系统设置失败', 'error');
    }
  }, [activeProjectId, toast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const selectProviderPreset = (nextProvider: string) => {
    setProvider(nextProvider);
    const preset = PROVIDER_PRESETS.find((p) => p.id === nextProvider);
    if (!preset) return;
    if (nextProvider === 'local') return;
    if (preset.defaultUrl) {
      const urlLow = baseUrl.trim().toLowerCase();
      const urlMatchesCurrentProvider =
        (nextProvider === 'deepseek' && urlLow.includes('deepseek')) ||
        (nextProvider === 'openai' && urlLow.includes('openai.com')) ||
        (nextProvider === 'gemini' && urlLow.includes('generativelanguage')) ||
        (nextProvider === 'anthropic' && urlLow.includes('anthropic'));
      if (!urlLow || !urlMatchesCurrentProvider) {
        setBaseUrl(preset.defaultUrl);
      }
    }
    if (preset.defaultModel) {
      // Auto-fill recommended model if blank or clearly from another provider
      const curLow = modelName.trim().toLowerCase();
      const matchesCurrentProvider =
        (nextProvider === 'deepseek' && curLow.startsWith('deepseek-')) ||
        (nextProvider === 'openai' &&
          (curLow.startsWith('gpt-') || curLow.startsWith('o1') || curLow.startsWith('o3') || curLow.startsWith('o4'))) ||
        (nextProvider === 'gemini' && curLow.startsWith('gemini-')) ||
        (nextProvider === 'anthropic' && curLow.startsWith('claude-'));
      if (!curLow || !matchesCurrentProvider) {
        setModelName(preset.defaultModel);
      }
    }
  };

  const handleApiKeyChange = (val: string) => {
    setApiKeyInput(val);
    // Prevent silent key drop: auto-switch away from 'local' as soon as user starts pasting a key!
    if (val.trim().length > 0 && provider === 'local') {
      const guessed = inferProviderFromText(baseUrl, modelName, val);
      selectProviderPreset(guessed);
      toast(`检测到输入 API Key，已自动切换提供方为 ${PROVIDER_PRESETS.find((p) => p.id === guessed)?.label || guessed}`, 'info');
    }
  };

  const handleToggleOffline = async () => {
    try {
      const next = !offlineMode;
      await apiFetch('/api/settings/offline', {
        method: 'POST',
        body: JSON.stringify({ offline_mode: next }),
      });
      await refreshWorkspace();
      toast(next ? '已切换至完全离线本地模式（首页将隐藏实时热榜）' : '已切换至在线模式', 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : '切换离线模式失败', 'error');
    }
  };

  const saveLlmConfigInternal = async (explicitApiKey?: string | null) => {
    const resolvedDaily = Math.max(0.05, Number(dailyBudget) || 2.0);
    const resolvedTask = Math.max(0.01, Number(taskBudget) || 0.3);
    const resolvedTimeout = Math.max(5, Math.min(180, Number(timeoutSec) || 60));
    const keyToSend = explicitApiKey !== undefined ? explicitApiKey : apiKeyInput.trim() ? apiKeyInput.trim() : null;
    const res = await apiFetch<
      LlmSettings & { key_unbound_due_to_domain_change?: boolean; provider_auto_inferred?: boolean }
    >('/api/settings/llm', {
      method: 'PUT',
      body: JSON.stringify({
        provider,
        base_url: baseUrl,
        model_name: modelName,
        api_key: keyToSend,
        daily_budget_usd: resolvedDaily,
        per_task_budget_usd: resolvedTask,
        timeout_seconds: resolvedTimeout,
      }),
    });
    setApiKeyInput('');
    setLlm(res);
    setProvider(res.provider);
    setBaseUrl(res.base_url);
    setModelName(res.model_name);
    setDailyBudget(String(res.daily_budget_usd));
    setTaskBudget(String(res.per_task_budget_usd));
    setTimeoutSec(String(res.timeout_seconds || 60));
    await refreshWorkspace();
    return res;
  };

  const handleSaveLlm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLlm(true);
    try {
      const res = await saveLlmConfigInternal();
      if (res.key_unbound_due_to_domain_change) {
        toast('已保存；检测到更换域名，已自动解绑旧 API 密钥！', 'info');
      } else if (res.provider_auto_inferred && res.has_key) {
        toast(`已自动识别提供方为 ${res.provider} 并加密持久化保存密钥`, 'success');
      } else if (res.provider === 'local') {
        toast('已切换为无密钥本地规则模式', 'info');
      } else if (res.has_key) {
        toast('模型配置已加密持久化保存（重启不丢失，页面仅显示掩码）', 'success');
      } else {
        toast('配置已保存，但尚未填入 API Key（填入并保存后即可激活真大模型）', 'info');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存模型配置失败', 'error');
    } finally {
      setSavingLlm(false);
    }
  };

  const handleClearSavedKey = async () => {
    setSavingLlm(true);
    try {
      await saveLlmConfigInternal('');
      setTestResult(null);
      toast('已清除本地加密保存的 API Key，切换回本地规则模式', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '清除密钥失败', 'error');
    } finally {
      setSavingLlm(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    try {
      // If user edited fields or pasted an unsaved API key, persist first so probe tests what they actually entered!
      const hasUnsavedChanges =
        apiKeyInput.trim().length > 0 ||
        (llm !== null &&
          (provider !== llm.provider ||
            baseUrl.trim() !== (llm.base_url || '').trim() ||
            modelName.trim() !== (llm.model_name || '').trim() ||
            Number(timeoutSec || 60) !== Number(llm.timeout_seconds || 60)));
      if (hasUnsavedChanges) {
        await saveLlmConfigInternal();
      }
      const res = await apiFetch<NonNullable<typeof testResult>>('/api/settings/llm/test', { method: 'POST' });
      setTestResult(res);
      toast(res.message, res.ok ? 'success' : 'error');
      void loadSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : '模型能力探测失败', 'error');
    } finally {
      setTestingLlm(false);
    }
  };

  const handleExportProjectJson = async () => {
    if (!activeProjectId) return;
    try {
      const data = await apiFetch<Record<string, unknown>>(`/api/projects/${activeProjectId}/export-json`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kernelstudio_project_${activeProjectId}_redacted.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('已导出当前项目的脱敏 JSON（不含密钥与仅本人素材）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '导出项目 JSON 失败', 'error');
    }
  };

  const handleImportProjectJson = async () => {
    if (!importJsonText.trim()) return;
    try {
      const parsed = JSON.parse(importJsonText);
      await apiFetch('/api/projects/import-json', { method: 'POST', body: JSON.stringify(parsed) });
      setImportJsonText('');
      await refreshWorkspace();
      toast('项目 JSON 校验并导入成功！', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入 JSON 格式校验失败', 'error');
    }
  };

  const handleCreateBackup = async () => {
    try {
      const res = await apiFetch<{ filename: string; verification: { ok: boolean } }>('/api/system/backups?label=manual', {
        method: 'POST',
      });
      toast(`已创建整机 SQLite 一致性快照 ${res.filename}（完整性校验：${res.verification.ok ? '通过' : '异常'}）`, 'success');
      void loadSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建快照失败', 'error');
    }
  };

  const handleRestoreBackup = async (filename: string) => {
    try {
      await apiFetch('/api/system/backups/restore', {
        method: 'POST',
        body: JSON.stringify({ filename }),
      });
      await refreshWorkspace();
      toast(`已从备份 ${filename} 恢复并校验整机数据库！`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '恢复快照失败', 'error');
    }
  };

  const handleToggleSource = async (src: SourceItem) => {
    try {
      await apiFetch(`/api/sources/${src.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !src.enabled }),
      });
      toast(`${src.display_name} 已${src.enabled ? '停用' : '启用'}`, 'success');
      void loadSettings();
    } catch (e) {
      toast(e instanceof Error ? e.message : '更新数据源失败', 'error');
    }
  };

  const handleResetSourceCircuit = async (src: SourceItem) => {
    try {
      await apiFetch(`/api/sources/${src.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ reset_circuit: true }),
      });
      toast(`已重置 ${src.display_name} 的熔断与失败计数`, 'success');
      void loadSettings();
    } catch (e) {
      toast(e instanceof Error ? e.message : '重置失败', 'error');
    }
  };

  const handleSaveScheduler = async () => {
    const resolvedInterval = Math.max(5, Math.min(1440, Number(pollInterval) || 30));
    try {
      const res = await apiFetch<{ poll_interval_minutes: number }>('/api/settings/scheduler', {
        method: 'PUT',
        body: JSON.stringify({ poll_interval_minutes: resolvedInterval }),
      });
      setPollInterval(String(res.poll_interval_minutes));
      toast(`已更新定时巡检刷新间隔为每 ${res.poll_interval_minutes} 分钟`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '更新刷新间隔失败', 'error');
    }
  };

  const displayedFetchLogs = onlyFailedLogs
    ? fetchLogs.filter((l) => l.status !== 'ok' && l.status !== 'cached_duplicate')
    : fetchLogs;

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === provider);
  const trimmedModelLow = modelName.trim().toLowerCase();
  const deepseekModelWarn =
    (provider === 'deepseek' || baseUrl.toLowerCase().includes('api.deepseek.com')) &&
    trimmedModelLow !== '' &&
    !trimmedModelLow.startsWith('deepseek-');
  const mismatchLocalWarn =
    provider === 'local' && !llm?.has_key && (baseUrl.toLowerCase().includes('http') || modelName.trim() !== '');

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <SettingsIcon className="w-4 h-4" />
            </span>
            <h1 className="ks-section-title">系统设置、模型接入与数据备份</h1>
          </div>
          <p className="ks-section-desc pl-10">
            API Key 本地加密持久化存储，绝不回显明文；单客户脱敏导出与整机 SQLite 快照严格分离。
          </p>
        </div>

        <button type="button" onClick={handleToggleOffline} className="ks-btn-secondary text-xs">
          {offlineMode ? <WifiOff className="w-3.5 h-3.5 text-amber-600" /> : <Wifi className="w-3.5 h-3.5 text-emerald-600" />}
          当前：{offlineMode ? '离线模式（点击切在线）' : '在线模式（点击切离线）'}
        </button>
      </div>

      {/* Row 1: Model Connection + Project Export/Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LLM Provider & Capabilities */}
        <form onSubmit={handleSaveLlm} className="lg:col-span-6 ks-card p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-primary" /> 模型接入与无密钥模式
            </h2>
            <div className="flex items-center gap-1.5">
              <span
                className={`ks-badge border ${
                  llm?.has_key && llm.provider !== 'local'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                    : 'bg-secondary text-muted-foreground border-border'
                }`}
              >
                {llm?.has_key
                  ? `密钥已加密持久化 (${llm.api_key_masked})`
                  : '无密钥 · 本地规则模式'}
              </span>
              {llm?.has_key && (
                <button
                  type="button"
                  onClick={handleClearSavedKey}
                  disabled={savingLlm}
                  className="ks-btn-ghost p-1 text-muted-foreground hover:text-rose-600"
                  title="清除已保存的 API Key"
                  aria-label="清除已保存的 API Key"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Quick Provider Preset Pills (Single clean source of truth) */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted-foreground">选择模型提供方（点击自动填充官方地址与推荐模型）</div>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProviderPreset(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-all ${
                    provider === p.id
                      ? 'bg-primary text-primary-foreground border-primary font-medium shadow-sm'
                      : 'bg-secondary/45 text-foreground hover:bg-secondary border-border/80'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {mismatchLocalWarn && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-semibold">当前仍处于「本地无密钥」模式，尚未保存有效 API Key</div>
                <div>若需启用 DeepSeek 真大模型，请点击上方「DeepSeek」标签，确认模型名（推荐 deepseek-chat / deepseek-flash），重新粘贴 API Key 并保存。</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">模型名</label>
              <input
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="如 deepseek-chat / gpt-4o-mini"
                className="ks-input text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Base URL（换域名自动解绑原密钥）</label>
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.deepseek.com/v1" className="ks-input text-xs font-mono" />
            </div>
          </div>

          {/* Clickable Recommended Model Chips */}
          {activePreset && activePreset.models.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 -mt-1.5">
              <span className="text-[11px] text-muted-foreground">推荐模型：</span>
              {activePreset.models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModelName(m.id)}
                  className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                    trimmedModelLow === m.id
                      ? 'bg-primary/10 text-primary border-primary/40 font-medium'
                      : 'bg-secondary/50 text-muted-foreground hover:text-foreground border-border/70'
                  }`}
                >
                  <span className="font-mono">{m.id}</span> · {m.desc}
                </button>
              ))}
            </div>
          )}

          {deepseekModelWarn && (
            <div className="rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
              提示：DeepSeek 官方接口常用模型 ID 为 <code className="font-mono font-semibold">deepseek-chat</code>、<code className="font-mono font-semibold">deepseek-flash</code> 或 <code className="font-mono font-semibold">deepseek-reasoner</code>，当前填的 <code className="font-mono">{modelName}</code> 可能导致接口报错 Model Not Exist（可点击下方「探测能力」验证）。
            </div>
          )}

          <div>
            <label className="block text-[11px] text-muted-foreground mb-1">
              API Key（本地加密持久化保存，重启自动恢复，绝不回显明文）
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => handleApiKeyChange(e.target.value)}
              placeholder={llm?.has_key ? `已保存 ${llm.api_key_masked}；留空保持不变，输入新密钥覆盖` : '粘贴你的 sk-... API Key'}
              autoComplete="off"
              className="ks-input text-xs font-mono"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">每日上限 (USD)</label>
              <input type="number" step="0.1" value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} className="ks-input text-xs tabular-nums" />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">单次上限 (USD)</label>
              <input type="number" step="0.05" value={taskBudget} onChange={(e) => setTaskBudget(e.target.value)} className="ks-input text-xs tabular-nums" />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">超时 (秒)</label>
              <input type="number" min={5} max={180} value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} className="ks-input text-xs tabular-nums" />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" disabled={savingLlm} className="ks-btn-primary flex-1 text-xs">
              {savingLlm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              保存模型配置
            </button>
            <button type="button" onClick={handleTestLlm} disabled={testingLlm} className="ks-btn-secondary flex-1 text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${testingLlm ? 'animate-spin' : ''}`} />
              {testingLlm ? '探测中...' : '探测文本/结构化/流式能力'}
            </button>
          </div>

          {testResult && (
            <div
              className={`ks-animate-in rounded-xl border p-3.5 space-y-2 ${
                testResult.ok
                  ? 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/35 dark:border-emerald-800'
                  : 'bg-rose-50/70 border-rose-200 dark:bg-rose-950/35 dark:border-rose-800'
              }`}
            >
              <div className="font-semibold flex items-center gap-2 text-foreground">
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span className="leading-snug">{testResult.message}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {[
                  { label: '文本对话', ok: Boolean(testResult.capabilities.text) },
                  { label: '结构化 JSON', ok: Boolean(testResult.capabilities.structured) },
                  { label: '流式响应', ok: Boolean(testResult.capabilities.streaming) },
                ].map((c) => (
                  <span
                    key={c.label}
                    className={`ks-badge border ${
                      c.ok
                        ? 'bg-emerald-100/80 text-emerald-900 border-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-200 dark:border-emerald-700'
                        : 'bg-card text-muted-foreground border-border'
                    }`}
                  >
                    {c.ok ? '✓' : '×'} {c.label}
                  </span>
                ))}
              </div>
              {testResult.capabilities.errors && Object.keys(testResult.capabilities.errors).length > 0 && (
                <div className="rounded-lg bg-card/80 border border-rose-200/80 dark:border-rose-800 p-2 text-[11px] text-rose-700 dark:text-rose-300 space-y-0.5 font-mono">
                  {Object.entries(testResult.capabilities.errors).map(([k, msg]) => (
                    <div key={k}>{k}: {msg}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Backup & Project Export/Import */}
        <div className="lg:col-span-6 space-y-4">
          <div className="ks-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary" /> 单客户脱敏 JSON 导出与导入校验
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              仅导出当前客户项目的已授权公开素材与结构化配置，自动脱敏客户名，绝不含任何 API 密钥或「仅本人」素材。
            </p>
            <button type="button" onClick={handleExportProjectJson} disabled={!activeProjectId} className="ks-btn-secondary w-full text-xs">
              <Download className="w-3.5 h-3.5" /> 导出当前项目脱敏 JSON
            </button>
            <textarea
              rows={3}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder="粘贴导出的 kernelstudio_export_v2 JSON 以导入为独立新项目..."
              className="ks-input font-mono text-[11px]"
            />
            <button type="button" onClick={handleImportProjectJson} className="ks-btn-primary w-full text-xs">
              <Upload className="w-3.5 h-3.5" /> 校验并导入项目 JSON
            </button>
          </div>

          <div className="ks-card p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Database className="w-4 h-4 text-primary" /> 整机 SQLite 一致性快照与恢复
              </h2>
              <button type="button" onClick={handleCreateBackup} className="ks-btn-primary text-xs">
                立即创建快照
              </button>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
              {backups.length === 0 ? (
                <p className="text-muted-foreground py-3 text-center">暂无本地快照。点击右上角创建 SQLite 一致性备份。</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="flex items-center justify-between rounded-xl border border-border/75 bg-secondary/35 px-3 py-2">
                    <div className="min-w-0">
                      <div className="font-mono font-medium truncate">{b.filename}</div>
                      <div className="text-[10px] text-muted-foreground tabular-nums">{(b.size_bytes / 1024).toFixed(1)} KB</div>
                    </div>
                    <button type="button" onClick={() => handleRestoreBackup(b.filename)} className="ks-btn-secondary py-1 px-2.5 text-xs shrink-0">
                      <RotateCcw className="w-3 h-3" /> 校验并恢复
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Data Sources Management Panel */}
      <div className="ks-card p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Radio className="w-4 h-4 text-primary" /> 数据源管理、能力许可与刷新间隔 ({sources.length})
            </h2>
            <p className="text-[11px] text-muted-foreground">
              各源独立限速、超时与熔断；展示真实成功时间、上游更新时间、缓存年龄与失败原因。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-muted-foreground shrink-0">定时巡检间隔(分)</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={pollInterval}
              onChange={(e) => setPollInterval(e.target.value)}
              className="ks-input text-xs w-20 py-1 h-8 tabular-nums"
            />
            <button type="button" onClick={handleSaveScheduler} className="ks-btn-secondary py-1 px-3 text-xs h-8">
              保存间隔
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border/75">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-secondary/40 text-muted-foreground">
              <tr>
                <th className="p-2.5 font-medium">数据源 / 榜种</th>
                <th className="p-2.5 font-medium">启停</th>
                <th className="p-2.5 font-medium">能力与授权条件</th>
                <th className="p-2.5 font-medium">最后成功 / 上游更新 / 缓存</th>
                <th className="p-2.5 font-medium">状态与失败原因</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {sources.map((s) => (
                <tr key={s.id} className={!s.enabled ? 'opacity-55' : 'hover:bg-secondary/20 transition-colors'}>
                  <td className="p-2.5">
                    <div className="font-semibold text-foreground">{s.display_name}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {s.id} · {s.platform}/{s.board_type}
                    </div>
                  </td>
                  <td className="p-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSource(s)}
                      className={`ks-btn py-1 px-2.5 text-[11px] border ${
                        s.enabled
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                          : 'bg-secondary text-muted-foreground border-border'
                      }`}
                    >
                      {s.enabled ? '已启用' : '已停用'}
                    </button>
                  </td>
                  <td className="p-2.5 max-w-[240px]">
                    <div className="text-foreground">{s.auth_conditions}</div>
                    <div className="text-[10px] text-muted-foreground">
                      能力：{s.capabilities.join(' / ') || '-'}
                    </div>
                  </td>
                  <td className="p-2.5 text-[11px] text-muted-foreground tabular-nums">
                    <div>成功：{s.last_success_at ? s.last_success_at.slice(0, 19).replace('T', ' ') : '尚未成功'}</div>
                    <div>上游：{s.upstream_updated_at ? s.upstream_updated_at.slice(0, 19).replace('T', ' ') : '未知'}</div>
                    <div>缓存：{s.cache_age_seconds !== null ? `${s.cache_age_seconds} 秒` : '无缓存'}</div>
                  </td>
                  <td className="p-2.5 max-w-[260px]">
                    {s.failure_count > 0 || s.circuit_open ? (
                      <div className="space-y-1.5">
                        <div className="text-rose-700 dark:text-rose-300 leading-snug">
                          失败 {s.failure_count} 次{s.circuit_open ? '（熔断中）' : ''}：{s.last_failure_reason || '未知错误'}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResetSourceCircuit(s)}
                          className="ks-btn-secondary py-0.5 px-2 text-[10px]"
                        >
                          重置熔断/清错
                        </button>
                      </div>
                    ) : (
                      <span className="ks-badge bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800">
                        健康
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fetch & Task Error Logs */}
      <div className="ks-card p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" /> 采集与任务错误日志（可定位到具体源）
          </h2>
          <label className="flex items-center gap-1.5 cursor-pointer text-muted-foreground">
            <input type="checkbox" checked={onlyFailedLogs} onChange={(e) => setOnlyFailedLogs(e.target.checked)} className="rounded accent-primary" />
            仅看失败/离线/熔断记录
          </label>
        </div>
        {displayedFetchLogs.length === 0 ? (
          <p className="text-muted-foreground">当前项目暂无匹配的采集日志。在首页或机会雷达执行一次巡检后将逐源记录。</p>
        ) : (
          <div className="overflow-x-auto max-h-60 overflow-y-auto rounded-xl border border-border/75">
            <table className="w-full text-left">
              <thead className="border-b bg-secondary/40 text-muted-foreground">
                <tr>
                  <th className="p-2.5 font-medium">时间</th>
                  <th className="p-2.5 font-medium">数据源</th>
                  <th className="p-2.5 font-medium">状态</th>
                  <th className="p-2.5 font-medium">原始/去重/可用</th>
                  <th className="p-2.5 font-medium">耗时(ms)</th>
                  <th className="p-2.5 font-medium">错误信息</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {displayedFetchLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2.5 font-mono text-[11px] tabular-nums">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2.5 font-mono">{log.source_id}</td>
                    <td className="p-2.5">
                      <span
                        className={`ks-badge border ${
                          log.status === 'ok'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                            : log.status === 'cached_duplicate'
                            ? 'bg-secondary border-border'
                            : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {FETCH_STATUS_LABELS[log.status] || log.status}
                      </span>
                    </td>
                    <td className="p-2.5 font-mono tabular-nums">{log.raw_count} / {log.dedup_count} / {log.usable_count}</td>
                    <td className="p-2.5 tabular-nums">{log.duration_ms}</td>
                    <td className="p-2.5 text-rose-700 dark:text-rose-300">{log.error_message || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* LLM Usage & Fallback Audit Log */}
      <div className="ks-card p-5 space-y-3 text-xs">
        <h2 className="text-sm font-semibold">模型调用与本地接管审计日志</h2>
        {usageLogs.length === 0 ? (
          <p className="text-muted-foreground">暂无调用记录。</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/75">
            <table className="w-full text-left">
              <thead className="border-b bg-secondary/40 text-muted-foreground">
                <tr>
                  <th className="p-2.5 font-medium">步骤</th>
                  <th className="p-2.5 font-medium">提供方 / 模型</th>
                  <th className="p-2.5 font-medium">状态</th>
                  <th className="p-2.5 font-medium">费用 (USD)</th>
                  <th className="p-2.5 font-medium">本地接管说明</th>
                  <th className="p-2.5 font-medium">耗时(ms)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {usageLogs.map((u) => (
                  <tr key={u.id}>
                    <td className="p-2.5 font-medium">{LLM_STEP_LABELS[u.step_name] || u.step_name}</td>
                    <td className="p-2.5">{u.provider}{u.model_name ? ` / ${u.model_name}` : ''}</td>
                    <td className="p-2.5">
                      <span
                        className={`ks-badge border ${
                          u.status === 'ok'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                            : u.status === 'provider_error'
                            ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800'
                            : 'bg-secondary border-border text-muted-foreground'
                        }`}
                      >
                        {LLM_STATUS_LABELS[u.status] || u.status}
                      </span>
                    </td>
                    <td className="p-2.5 font-mono tabular-nums">
                      {typeof u.estimated_cost_usd === 'number' ? `$${u.estimated_cost_usd.toFixed(5)}` : '-'}
                    </td>
                    <td className="p-2.5 text-muted-foreground">{u.fallback_scope || '-'}</td>
                    <td className="p-2.5 tabular-nums">{u.latency_ms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
