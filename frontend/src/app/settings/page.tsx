'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch } from '@/lib/api';

interface LlmSettings {
  provider: string;
  base_url: string;
  model_name: string;
  api_key_masked: string;
  has_key: boolean;
  daily_budget_usd: number;
  per_task_budget_usd: number;
  timeout_seconds: number;
  capabilities: { text?: boolean; structured?: boolean; streaming?: boolean; mode?: string };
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

export default function SettingsPage() {
  const { activeProjectId, offlineMode, refreshWorkspace, toast } = useWorkspace();

  const [llm, setLlm] = useState<LlmSettings | null>(null);
  const [provider, setProvider] = useState('local');
  const [baseUrl, setBaseUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [dailyBudget, setDailyBudget] = useState(2.0);
  const [taskBudget, setTaskBudget] = useState(0.3);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; capabilities: Record<string, unknown> } | null>(null);
  const [usageLogs, setUsageLogs] = useState<Array<{ id: string; step_name: string; provider: string; status: string; fallback_scope: string; latency_ms: number }>>([]);

  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [importJsonText, setImportJsonText] = useState('');

  // Data Sources & Scheduler & Fetch Logs
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [pollInterval, setPollInterval] = useState(30);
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
      setDailyBudget(l.daily_budget_usd);
      setTaskBudget(l.per_task_budget_usd);
      setUsageLogs(u);
      setBackups(b);
      setSources(srcList);
      setPollInterval(sched.poll_interval_minutes || 30);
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

  const handleSaveLlm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<LlmSettings & { key_unbound_due_to_domain_change?: boolean }>('/api/settings/llm', {
        method: 'PUT',
        body: JSON.stringify({
          provider,
          base_url: baseUrl,
          model_name: modelName,
          api_key: apiKeyInput ? apiKeyInput : null,
          daily_budget_usd: dailyBudget,
          per_task_budget_usd: taskBudget,
        }),
      });
      setApiKeyInput(''); // Never retain plaintext secret in browser state
      setLlm(res);
      toast(
        res.key_unbound_due_to_domain_change
          ? '已保存；检测到更换域名，已自动解绑旧 API 密钥！'
          : '模型配置已保存（密钥仅保留服务端掩码）',
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存模型配置失败', 'error');
    }
  };

  const handleTestLlm = async () => {
    try {
      const res = await apiFetch<NonNullable<typeof testResult>>('/api/settings/llm/test', { method: 'POST' });
      setTestResult(res);
      toast(res.message, res.ok ? 'success' : 'error');
      void loadSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : '模型能力探测失败', 'error');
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
    try {
      const res = await apiFetch<{ poll_interval_minutes: number }>('/api/settings/scheduler', {
        method: 'PUT',
        body: JSON.stringify({ poll_interval_minutes: pollInterval }),
      });
      setPollInterval(res.poll_interval_minutes);
      toast(`已更新定时巡检刷新间隔为每 ${res.poll_interval_minutes} 分钟`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '更新刷新间隔失败', 'error');
    }
  };

  const displayedFetchLogs = onlyFailedLogs
    ? fetchLogs.filter((l) => l.status !== 'ok' && l.status !== 'cached_duplicate')
    : fetchLogs;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">系统设置、模型接入、安全脱敏与整机备份</h1>
          <p className="text-xs text-muted-foreground">
            默认仅监听 127.0.0.1；模型密钥仅服务端内存只写不回显；单客户导出与整机 SQLite 备份严格分离。
          </p>
        </div>

        <button type="button" onClick={handleToggleOffline} className="ks-btn-secondary text-xs">
          <WifiOff className="w-3.5 h-3.5" />
          当前：{offlineMode ? '离线模式（点击切在线）' : '在线模式（点击切离线）'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LLM Provider & Capabilities */}
        <form onSubmit={handleSaveLlm} className="lg:col-span-6 ks-card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-primary" /> 模型接入与无密钥模式
            </h2>
            <span className="ks-badge bg-secondary">
              {llm?.has_key ? `密钥已绑定 (${llm.api_key_masked})` : '无密钥 · 本地规则模式'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-muted-foreground">提供方</label>
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className="ks-input text-xs">
                <option value="local">本地规则模式（无密钥全流程）</option>
                <option value="openai">OpenAI</option>
                <option value="deepseek">DeepSeek</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="openai_compatible">其他 OpenAI 兼容端点</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">模型名</label>
              <input value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder="如 deepseek-chat / gpt-4o-mini" className="ks-input text-xs" />
            </div>
          </div>

          <div>
            <label className="text-[11px] text-muted-foreground">Base URL（更换域名时将自动解绑原密钥）</label>
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.deepseek.com/v1" className="ks-input text-xs" />
          </div>

          <div>
            <label className="text-[11px] text-muted-foreground">API Key（只写不回显，绝不落盘前端或日志）</label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="留空保持当前配置；输入新密钥以更新"
              autoComplete="off"
              className="ks-input text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-muted-foreground">每日预算上限 (USD)</label>
              <input type="number" step="0.1" value={dailyBudget} onChange={(e) => setDailyBudget(Number(e.target.value))} className="ks-input text-xs" />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">单次任务上限 (USD)</label>
              <input type="number" step="0.05" value={taskBudget} onChange={(e) => setTaskBudget(Number(e.target.value))} className="ks-input text-xs" />
            </div>
          </div>

          <div className="flex gap-2">
            <button type="submit" className="ks-btn-primary flex-1 text-xs">保存模型配置</button>
            <button type="button" onClick={handleTestLlm} className="ks-btn-secondary flex-1 text-xs">
              <RefreshCw className="w-3.5 h-3.5" /> 探测文本/结构化/流式能力
            </button>
          </div>

          {testResult && (
            <div className="rounded bg-secondary/50 p-2.5 space-y-1">
              <div className="font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-primary" /> {testResult.message}
              </div>
              <div className="text-[11px] text-muted-foreground">
                能力矩阵：文本={String(testResult.capabilities.text ?? false)} ｜ 结构化JSON={String(testResult.capabilities.structured ?? false)} ｜ 流式={String(testResult.capabilities.streaming ?? false)}
              </div>
            </div>
          )}
        </form>

        {/* Backup & Project Export/Import */}
        <div className="lg:col-span-6 space-y-4">
          <div className="ks-card p-4 space-y-3 text-xs">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-primary" /> 单客户脱敏 JSON 导出与导入校验
            </h2>
            <p className="text-muted-foreground">
              仅导出当前客户项目的已授权公开素材与结构化配置，自动脱敏客户名且绝不含任何 API 密钥或「仅本人」素材。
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

          <div className="ks-card p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Database className="w-4 h-4 text-primary" /> 整机 SQLite 一致性快照与恢复
              </h2>
              <button type="button" onClick={handleCreateBackup} className="ks-btn-primary text-xs">
                立即创建快照
              </button>
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {backups.length === 0 ? (
                <p className="text-muted-foreground">暂无本地快照。点击右上角创建 SQLite 一致性备份。</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="flex items-center justify-between rounded bg-secondary/40 px-2.5 py-1.5">
                    <div>
                      <div className="font-mono font-medium">{b.filename}</div>
                      <div className="text-[10px] text-muted-foreground">{(b.size_bytes / 1024).toFixed(1)} KB</div>
                    </div>
                    <button type="button" onClick={() => handleRestoreBackup(b.filename)} className="ks-btn-secondary py-1 px-2 text-xs">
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
      <div className="ks-card p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Radio className="w-4 h-4 text-primary" /> 数据源管理、能力许可与刷新间隔 ({sources.length})
            </h2>
            <p className="text-[11px] text-muted-foreground">
              各源独立限速、超时与熔断；展示真实成功时间、上游更新时间、缓存年龄与失败原因，严禁绕过登录墙。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-muted-foreground">定时巡检间隔(分)</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={pollInterval}
              onChange={(e) => setPollInterval(Number(e.target.value) || 30)}
              className="ks-input text-xs w-20 py-1"
            />
            <button type="button" onClick={handleSaveScheduler} className="ks-btn-secondary py-1 px-2.5 text-xs">
              保存间隔
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/40">
              <tr>
                <th className="p-2">数据源 / 榜种</th>
                <th className="p-2">启停</th>
                <th className="p-2">能力与授权条件</th>
                <th className="p-2">最后成功 / 上游更新 / 缓存</th>
                <th className="p-2">状态与失败原因</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {sources.map((s) => (
                <tr key={s.id} className={!s.enabled ? 'opacity-60' : ''}>
                  <td className="p-2">
                    <div className="font-medium">{s.display_name}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {s.id} · {s.platform}/{s.board_type}
                    </div>
                  </td>
                  <td className="p-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSource(s)}
                      className={`ks-btn py-0.5 px-2 text-[11px] ${
                        s.enabled
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {s.enabled ? '已启用' : '已停用'}
                    </button>
                  </td>
                  <td className="p-2 max-w-[240px]">
                    <div className="text-foreground">{s.auth_conditions}</div>
                    <div className="text-[10px] text-muted-foreground">
                      能力：{s.capabilities.join(' / ') || '-'}
                    </div>
                  </td>
                  <td className="p-2 text-[11px] text-muted-foreground">
                    <div>成功：{s.last_success_at ? s.last_success_at.slice(0, 19).replace('T', ' ') : '尚未成功'}</div>
                    <div>上游：{s.upstream_updated_at ? s.upstream_updated_at.slice(0, 19).replace('T', ' ') : '未知'}</div>
                    <div>缓存年龄：{s.cache_age_seconds !== null ? `${s.cache_age_seconds} 秒` : '无缓存'}</div>
                  </td>
                  <td className="p-2 max-w-[260px]">
                    {s.failure_count > 0 || s.circuit_open ? (
                      <div className="space-y-1">
                        <div className="text-rose-700 dark:text-rose-300">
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
                      <span className="text-emerald-700 dark:text-emerald-300">健康</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fetch & Task Error Logs */}
      <div className="ks-card p-4 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-primary" /> 采集与任务错误日志（可定位到具体源）
          </h2>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={onlyFailedLogs} onChange={(e) => setOnlyFailedLogs(e.target.checked)} />
            仅看失败/离线/熔断记录
          </label>
        </div>
        {displayedFetchLogs.length === 0 ? (
          <p className="text-muted-foreground">当前项目暂无匹配的采集日志。在首页或机会雷达执行一次巡检后将逐源记录。</p>
        ) : (
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className="p-2">时间</th>
                  <th className="p-2">数据源</th>
                  <th className="p-2">状态</th>
                  <th className="p-2">原始/去重/可用</th>
                  <th className="p-2">耗时(ms)</th>
                  <th className="p-2">错误信息</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {displayedFetchLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2 font-mono text-[11px]">{log.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2 font-mono">{log.source_id}</td>
                    <td className="p-2">
                      <span
                        className={`ks-badge ${
                          log.status === 'ok'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                            : log.status === 'cached_duplicate'
                            ? 'bg-secondary'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="p-2 font-mono">{log.raw_count} / {log.dedup_count} / {log.usable_count}</td>
                    <td className="p-2">{log.duration_ms}</td>
                    <td className="p-2 text-rose-700 dark:text-rose-300">{log.error_message || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* LLM Usage & Fallback Audit Log */}
      <div className="ks-card p-4 space-y-2 text-xs">
        <h2 className="text-sm font-semibold">模型调用与本地接管审计日志</h2>
        {usageLogs.length === 0 ? (
          <p className="text-muted-foreground">暂无调用记录。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className="p-2">步骤</th>
                  <th className="p-2">提供方</th>
                  <th className="p-2">状态</th>
                  <th className="p-2">本地接管说明</th>
                  <th className="p-2">耗时(ms)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {usageLogs.map((u) => (
                  <tr key={u.id}>
                    <td className="p-2 font-mono">{u.step_name}</td>
                    <td className="p-2">{u.provider}</td>
                    <td className="p-2">{u.status}</td>
                    <td className="p-2 text-muted-foreground">{u.fallback_scope || '-'}</td>
                    <td className="p-2">{u.latency_ms}</td>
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
