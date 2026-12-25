'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CopyCheck,
  ExternalLink,
  FileText,
  Film,
  Flame,
  Info,
  Layers,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Palette,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { EXAMPLE } from '@/lib/v31/types';
import { Reference } from '@/components/v31/Reference';
import { useCopilot } from '@/components/CopilotContext';
import { apiFetch } from '@/lib/api';
import {
  CanvasGraphDetail,
  PLATFORM_OPTIONS,
  PlatformCode,
  VideoMediaCapabilities,
  VideoReferenceItem,
  getPlatformBadgeStyle,
  platformCodeToCn,
} from '@/lib/v3Types';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function VideoImitationWorkbench({ initialUrl = '' }: { initialUrl?: string }) {
  return EXAMPLE ? <Reference formatSec={formatSec} /> : <ConnectedVideo initialUrl={initialUrl}/>;
}

function ConnectedVideo({ initialUrl }: { initialUrl: string }) {
  const router = useRouter();
  const { activeProjectId, activeAccountId, activePlatform, refreshCanvases, toast } = useWorkspace();
  const { sendMessage, bindCanvas, openCopilot } = useCopilot();

  // Input controls
  const [inputMode, setInputMode] = useState<'url' | 'text'>('url');
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [manualText, setManualText] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualPlatform, setManualPlatform] = useState('抖音');
  const [extracting, setExtracting] = useState(false);

  // Capabilities & Library
  const [caps, setCaps] = useState<VideoMediaCapabilities | null>(null);
  const [showEnvGuide, setShowEnvGuide] = useState(false);
  const [refs, setRefs] = useState<VideoReferenceItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [activeRef, setActiveRef] = useState<VideoReferenceItem | null>(null);

  // Detail card sub-tabs
  const [detailTab, setDetailTab] = useState<'transcript' | 'skeleton' | 'reconstruct'>('skeleton');
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  // Inline manual transcript supplement / re-analyze
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [reanalyzing, setReanalyzing] = useState(false);

  // Reconstruct (换血不换骨) controls
  const [newTopic, setNewTopic] = useState('');
  const [targetPlatform, setTargetPlatform] = useState<PlatformCode>(activePlatform);
  const [sendingCanvas, setSendingCanvas] = useState(false);

  useEffect(() => {
    setTargetPlatform(activePlatform);
  }, [activePlatform]);

  useEffect(() => {
    if (initialUrl) {
      setUrlInput(initialUrl);
      setInputMode('url');
    }
  }, [initialUrl]);

  const loadLibrary = useCallback(async () => {
    if (!activeProjectId) return;
    setLoadingList(true);
    try {
      const [list, capInfo] = await Promise.all([
        apiFetch<VideoReferenceItem[]>(`/api/projects/${activeProjectId}/video-references`),
        apiFetch<VideoMediaCapabilities>('/api/video-tools/capabilities').catch(() => null),
      ]);
      setRefs(list);
      if (capInfo) setCaps(capInfo);
      setActiveRef((prev) => {
        if (prev) {
          const refreshed = list.find((x) => x.id === prev.id);
          if (refreshed) return refreshed;
        }
        return list[0] || null;
      });
    } catch {
      setRefs([]);
    } finally {
      setLoadingList(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || extracting) return;
    if (inputMode === 'url' && !urlInput.trim()) return;
    if (inputMode === 'text' && !manualText.trim()) return;

    setExtracting(true);
    try {
      const body =
        inputMode === 'url'
          ? {
              url: urlInput.trim(),
              manual_transcript: '',
              enable_asr: true,
              extract_keyframes: true,
              save_to_library: true,
            }
          : {
              url: '',
              manual_transcript: manualText.trim(),
              title: manualTitle.trim(),
              platform: manualPlatform,
              enable_asr: false,
              extract_keyframes: false,
              save_to_library: true,
            };

      const extracted = await apiFetch<VideoReferenceItem>(
        `/api/projects/${activeProjectId}/video-references/extract`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );

      setRefs((prev) => [extracted, ...prev.filter((x) => x.id !== extracted.id)]);
      setActiveRef(extracted);
      setDetailTab('skeleton');
      setEditingTranscript(false);
      if (inputMode === 'url') {
        setUrlInput('');
      } else {
        setManualText('');
        setManualTitle('');
      }
      toast('文案提取与爆款骨架拆解完成，已存入「⭐ 对标学习库」', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '视频解析失败，请检查链接或改用粘贴文案', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleCopyText = async (text: string, idKey: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(idKey);
      toast('已复制纯净口播文案', 'success');
      setTimeout(() => setCopiedId((prev) => (prev === idKey ? '' : prev)), 2000);
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleReanalyzeTranscript = async () => {
    if (!activeProjectId || !activeRef || !transcriptDraft.trim()) return;
    setReanalyzing(true);
    try {
      const updated = await apiFetch<VideoReferenceItem>(
        `/api/projects/${activeProjectId}/video-references/${activeRef.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ transcript_text: transcriptDraft.trim() }),
        }
      );
      setActiveRef(updated);
      setRefs((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setEditingTranscript(false);
      setDetailTab('skeleton');
      toast('已按补充口播逐字稿重新拆解爆款骨架', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '重新拆解失败', 'error');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleDeleteRef = async (refItem: VideoReferenceItem) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/video-references/${refItem.id}`, {
        method: 'DELETE',
      });
      const next = refs.filter((x) => x.id !== refItem.id);
      setRefs(next);
      if (activeRef?.id === refItem.id) {
        setActiveRef(next[0] || null);
      }
      toast('已从对标学习库移除', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleSendToCanvas = async (refItem: VideoReferenceItem, withAiReconstruct: boolean) => {
    if (!activeProjectId || sendingCanvas) return;
    setSendingCanvas(true);
    try {
      const topicClean = newTopic.trim();
      const canvasTitle = topicClean
        ? `复刻·${topicClean.slice(0, 24)}`
        : `对标复刻·${refItem.title.slice(0, 22)}`;

      const created = await apiFetch<CanvasGraphDetail & { attached_node_id?: string }>(
        `/api/projects/${activeProjectId}/video-references/${refItem.id}/to-canvas`,
        {
          method: 'POST',
          body: JSON.stringify({
            platform: targetPlatform,
            canvas_title: canvasTitle,
            account_id: activeAccountId || null,
          }),
        }
      );

      await refreshCanvases();
      bindCanvas(created);
      router.push(`/canvas?id=${encodeURIComponent(created.id)}`);

      if (withAiReconstruct) {
        openCopilot();
        const themeLine = topicClean
          ? `把我自己的新主题「${topicClean}」套进这条视频的骨架里`
          : '结合我的博主定位，给我选一个最贴合我赛道的新主题套进这条骨架';
        const prompt =
          `我刚把对标视频《${refItem.title}》（reference_id=${refItem.id}）作为上游对标节点放入了当前画布。` +
          `请先读取画布与对标骨架（保留它的 0~3 秒钩子、痛点拉扯节奏、核心反转点与结尾互动设计），` +
          `${themeLine}，目标平台是「${platformCodeToCn(targetPlatform)}」。` +
          `请严禁照抄原句，直接调用 canvas_create_storyboard 把全新的原创策略节点和 4~5 镜可实拍分镜写入画布！`;
        setNewTopic('');
        void sendMessage(prompt, {
          graphId: created.id,
          platform: targetPlatform,
          skill: 'style-imitation',
        });
      } else {
        toast('已作为「对标节点」放入自由画布，连线即可让 AI 套壳重构', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '送入画布失败', 'error');
    } finally {
      setSendingCanvas(false);
    }
  };

  const handleAskAiDeepBreakdown = (refItem: VideoReferenceItem) => {
    openCopilot();
    void sendMessage(
      `请调用 video_reference_get 读取对标视频 reference_id=${refItem.id}（《${refItem.title}》），用大白话帮我精讲它的 0~3 秒钩子、情绪拉扯、核心反转与镜头语气，并结合我的博主风格推荐 2 个换血不换骨的原创翻拍方向。`,
      { skill: 'style-imitation' }
    );
  };

  const style = activeRef?.style_analysis || {};
  const transcript = activeRef?.transcript;

  return (
    <div className="space-y-6" data-testid="video-imitation-workbench">
      {/* 1. Extractor Hero Card (小云雀爆款复刻 + 轻抖提文案) */}
      <div className="ks-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
              <Film className="w-4 h-4 text-primary" /> 一键提文案 & 看片拆骨架
            </h2>
            <p className="text-xs text-muted-foreground">
              粘贴 B 站 / 抖音 / 小红书视频链接，自动提纯净口播稿、拆解 0~3 秒钩子与时间轴骨架，一键拖进画布「换血不换骨」原创重构。
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-xl border border-border/80 bg-secondary/45 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setInputMode('url')}
                className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                  inputMode === 'url' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Link2 className="w-3 h-3" /> 贴视频链接
                </span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('text')}
                className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                  inputMode === 'text' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3 h-3" /> 直接贴文案
                </span>
              </button>
            </div>
          </div>
        </div>

        <form onSubmit={handleExtract} className="space-y-3">
          {inputMode === 'url' ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                data-testid="video-extract-url-input"
                placeholder="粘贴 B 站链接 / BV号 / b23.tv、抖音或小红书分享链接..."
                className="ks-input text-xs flex-1 py-2.5"
              />
              <button
                type="submit"
                disabled={!activeProjectId || extracting || !urlInput.trim()}
                data-testid="video-extract-submit-btn"
                className="ks-btn-primary text-xs px-5 py-2.5 shrink-0"
              >
                {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {extracting ? '正在看片拆解...' : '一键提文案 & 拆骨架'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={manualPlatform}
                  onChange={(e) => setManualPlatform(e.target.value)}
                  className="ks-input py-2 text-xs sm:w-28"
                >
                  <option value="抖音">抖音</option>
                  <option value="小红书">小红书</option>
                  <option value="B站">B站</option>
                </select>
                <input
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="给这条对标文案起个名字（可选）..."
                  className="ks-input py-2 text-xs flex-1"
                />
              </div>
              <textarea
                rows={4}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                data-testid="video-manual-transcript-input"
                placeholder="把刷到的爆款口播文案、小红书笔记正文或截图识别文字粘在这里，自动拆解 0~3 秒钩子、反转节奏与口播语气..."
                className="ks-input text-xs resize-y"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!activeProjectId || extracting || !manualText.trim()}
                  data-testid="video-extract-submit-btn"
                  className="ks-btn-primary text-xs px-5 py-2"
                >
                  {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                  {extracting ? '拆解中...' : '拆爆款骨架并入库'}
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Subtle Local Media Capability Status Pill (graceful guide, never an error wall) */}
        {caps && (
          <div className="rounded-xl border border-border/75 bg-secondary/35 px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                  <Check className="w-3 h-3" /> 官方字幕 + 封面/简介/高赞热评/弹幕 开箱可用
                </span>
                <span className="text-border">|</span>
                <span className={caps.can_asr ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>
                  语音转写：{caps.can_asr ? `${caps.whisper_backend} 已就绪` : '未装可选依赖（自动降级）'}
                </span>
                <span className="text-border">|</span>
                <span className={caps.can_keyframes ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>
                  关键帧拼图：{caps.can_keyframes ? 'FFmpeg 已就绪' : '未装 FFmpeg'}
                </span>
              </div>
              {caps.install_guide.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowEnvGuide((v) => !v)}
                  className="inline-flex items-center gap-1 text-primary hover:underline font-medium shrink-0"
                >
                  <Terminal className="w-3 h-3" />
                  {showEnvGuide ? '收起安装引导' : '可选增强引导'}
                  {showEnvGuide ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              )}
            </div>

            {showEnvGuide && caps.install_guide.length > 0 && (
              <div className="mt-2.5 pt-2.5 border-t border-border/70 space-y-2">
                <p className="text-muted-foreground">
                  不安装也完全不影响使用。如果你希望给<strong>无字幕视频</strong>自动做本地语音转写或 FFmpeg 抽帧拼图，可在终端执行：
                </p>
                <div className="space-y-1.5">
                  {caps.install_guide.map((step) => (
                    <div
                      key={step.tool}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card border border-border/70 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">{step.tool}</span>
                        <span className="text-muted-foreground ml-1.5">· {step.purpose}</span>
                      </div>
                      <code className="text-[10.5px] font-mono bg-secondary px-2 py-0.5 rounded text-foreground">
                        {step.command}
                      </code>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Active Dissection Showcase */}
      {activeRef && (
        <div className="ks-card overflow-hidden" data-testid="video-reference-detail">
          {/* Showcase Header */}
          <div className="p-5 border-b border-border/75 bg-gradient-to-r from-primary/[0.05] via-transparent to-rose-500/[0.04]">
            <div className="flex flex-col md:flex-row gap-4 items-start justify-between">
              <div className="flex gap-3.5 min-w-0 flex-1">
                {activeRef.cover_url ? (
                  <div className="w-28 h-20 sm:w-36 sm:h-24 rounded-xl overflow-hidden bg-secondary shrink-0 border border-border/70">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeRef.cover_url}
                      alt={activeRef.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-24 h-20 rounded-xl bg-gradient-to-br from-primary/15 to-rose-500/15 border border-primary/20 flex items-center justify-center shrink-0">
                    <Film className="w-7 h-7 text-primary/80" />
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(activeRef.platform)}`}>
                      {activeRef.platform}
                    </span>
                    {transcript?.stats?.low_follower_hit && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gradient-to-r from-orange-500 to-rose-500 text-white">
                        <Flame className="w-2.5 h-2.5" /> 低粉爆款
                      </span>
                    )}
                    {transcript?.source_label && (
                      <span className="ks-badge bg-secondary/80 text-muted-foreground py-0 text-[10px]">
                        {transcript.source_label}
                      </span>
                    )}
                    {activeRef.duration_text && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums">
                        <Clock className="w-3 h-3" /> {activeRef.duration_text}
                      </span>
                    )}
                  </div>

                  <h3 className="text-base font-semibold text-foreground leading-snug">{activeRef.title}</h3>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                    {activeRef.author_name && <span>@{activeRef.author_name}</span>}
                    {transcript?.stats?.views_text && <span>{transcript.stats.views_text}</span>}
                    {activeRef.url && (
                      <a
                        href={activeRef.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        原视频 <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Quick CTAs */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyText(transcript?.text || '', activeRef.id)}
                  className="ks-btn-secondary py-1.5 px-3 text-xs rounded-xl"
                >
                  {copiedId === activeRef.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" /> 已复制文案
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> 一键复制文案
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleAskAiDeepBreakdown(activeRef)}
                  className="ks-btn-soft py-1.5 px-3 text-xs rounded-xl"
                >
                  <Sparkles className="w-3.5 h-3.5" /> AI 精拆
                </button>
                <button
                  type="button"
                  disabled={sendingCanvas}
                  onClick={() => setDetailTab('reconstruct')}
                  className="ks-btn-primary py-1.5 px-3.5 text-xs rounded-xl"
                >
                  <CopyCheck className="w-3.5 h-3.5" /> 换血套壳进画布
                </button>
              </div>
            </div>

            {/* Inner 3-Tab Switch */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {[
                { key: 'skeleton' as const, label: '爆款时间轴骨架', icon: Layers },
                { key: 'transcript' as const, label: '纯净口播逐字稿', icon: FileText },
                { key: 'reconstruct' as const, label: '换血不换骨 · 套壳重构', icon: Palette },
              ].map((t) => {
                const Icon = t.icon;
                const active = detailTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setDetailTab(t.key)}
                    data-testid={`video-detail-tab-${t.key}`}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                      active
                        ? 'bg-foreground text-background shadow-sm'
                        : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail Body */}
          <div className="p-5">
            {detailTab === 'skeleton' && (
              <div className="space-y-4">
                {style.reusable_skeleton_formula && (
                  <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-primary">可复刻爆款骨架公式</div>
                      <div className="text-sm font-semibold text-foreground">{style.reusable_skeleton_formula}</div>
                    </div>
                    {style.style_tags && style.style_tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {style.style_tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2.5 py-0.5 rounded-full bg-card border border-primary/20 text-[11px] text-primary font-medium"
                          >
                            #{tag.replace(/^#+/, '')}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {transcript?.degraded_reason && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                      <span>{transcript.degraded_reason}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTranscriptDraft(transcript.text || '');
                        setEditingTranscript(true);
                        setDetailTab('transcript');
                      }}
                      className="text-primary font-semibold hover:underline shrink-0"
                    >
                      贴文案重拆 →
                    </button>
                  </div>
                )}

                {/* 4-Stage Viral Skeleton Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-rose-600 dark:text-rose-300">
                        ① 0~3 秒黄金钩子
                      </span>
                      <span className="text-[10.5px] font-mono text-muted-foreground">
                        {style.hook_0_3s?.time_range || '00:00 - 00:03'}
                      </span>
                    </div>
                    {style.hook_0_3s?.type && (
                      <span className="inline-block px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-200 text-[10.5px] font-medium">
                        {style.hook_0_3s.type}
                      </span>
                    )}
                    <p className="text-xs text-foreground leading-relaxed">{style.hook_0_3s?.summary}</p>
                    {style.hook_0_3s?.why_it_works && (
                      <p className="text-[11px] text-muted-foreground leading-relaxed">{style.hook_0_3s.why_it_works}</p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                        ② 情绪 / 痛点拉扯段
                      </span>
                      <span className="text-[10.5px] font-mono text-muted-foreground">
                        {style.tension_section?.time_range}
                      </span>
                    </div>
                    <p className="text-xs text-foreground leading-relaxed">{style.tension_section?.summary}</p>
                    {style.tension_section?.emotion_arc && (
                      <p className="text-[11px] text-muted-foreground">情绪曲线：{style.tension_section.emotion_arc}</p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.04] p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                        ③ 核心干货 / 反转点
                      </span>
                      <span className="text-[10.5px] font-mono text-muted-foreground">
                        {style.core_twist?.time_range}
                      </span>
                    </div>
                    <p className="text-xs text-foreground leading-relaxed">{style.core_twist?.summary}</p>
                    {style.core_twist?.twist_mechanism && (
                      <p className="text-[11px] text-muted-foreground">{style.core_twist.twist_mechanism}</p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        ④ 结尾互动钩子
                      </span>
                      <span className="text-[10.5px] font-mono text-muted-foreground">
                        {style.ending_cta?.time_range}
                      </span>
                    </div>
                    <p className="text-xs text-foreground leading-relaxed">{style.ending_cta?.summary}</p>
                    {style.ending_cta?.interaction_hook && (
                      <p className="text-[11px] text-muted-foreground">{style.ending_cta.interaction_hook}</p>
                    )}
                  </div>
                </div>

                {/* Camera Rhythm & Spoken Tone */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-xl border border-border/80 bg-secondary/35 p-3.5 space-y-1">
                    <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-sky-500" /> 镜头景别切换节奏
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{style.camera_rhythm}</p>
                  </div>

                  <div className="rounded-xl border border-border/80 bg-secondary/35 p-3.5 space-y-1">
                    <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-primary" /> 口播语气特征
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{style.spoken_tone?.summary}</p>
                  </div>
                </div>

                {/* Optional FFmpeg Keyframe Contact Sheet */}
                {activeRef.keyframe_grid_url && (
                  <div className="rounded-xl border border-border/80 bg-secondary/30 p-3.5 space-y-2">
                    <div className="text-xs font-semibold text-foreground">关键帧抽帧网格图（FFmpeg 自动拼接）</div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeRef.keyframe_grid_url}
                      alt="视频关键帧网格图"
                      className="w-full max-w-2xl rounded-lg border border-border"
                    />
                  </div>
                )}

                {/* High-Like Viewer Comments */}
                {transcript?.hot_comments && transcript.hot_comments.length > 0 && (
                  <div className="rounded-xl border border-border/80 bg-secondary/30 p-3.5 space-y-2">
                    <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 text-amber-500" /> 高赞评论区共鸣（{transcript.hot_comments.length}）
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {transcript.hot_comments.slice(0, 4).map((c, i) => (
                        <div key={i} className="rounded-lg bg-card border border-border/70 px-3 py-2 text-xs space-y-1">
                          <p className="text-foreground/90 leading-relaxed">“{c.text}”</p>
                          <div className="text-[10.5px] text-muted-foreground flex items-center justify-between">
                            <span>{c.author ? `@${c.author}` : '观众热评'}</span>
                            <span className="tabular-nums">{c.likes.toLocaleString()} 赞</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {detailTab === 'transcript' && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-foreground">纯净口播逐字稿</span>
                    <span className="ks-badge bg-secondary text-muted-foreground text-[10px]">
                      {transcript?.source_label || '提取文案'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {transcript?.segments && transcript.segments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowTimestamps((v) => !v)}
                        className="ks-btn-ghost py-1 px-2.5 text-xs"
                      >
                        <Clock className="w-3.5 h-3.5" /> {showTimestamps ? '切回纯净稿' : '显示时间轴'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTranscriptDraft(transcript?.text || '');
                        setEditingTranscript((v) => !v);
                      }}
                      className="ks-btn-ghost py-1 px-2.5 text-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> {editingTranscript ? '取消编辑' : '补充文案并重拆'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(transcript?.text || '', `${activeRef.id}_copy`)}
                      data-testid="copy-transcript-btn"
                      className="ks-btn-primary py-1.5 px-3 text-xs"
                    >
                      {copiedId === `${activeRef.id}_copy` ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> 已复制
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> 一键复制逐字稿
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {editingTranscript ? (
                  <div className="space-y-2.5">
                    <textarea
                      rows={8}
                      value={transcriptDraft}
                      onChange={(e) => setTranscriptDraft(e.target.value)}
                      placeholder="贴入完整口播逐字稿或修正文字，保存后将立刻重新拆解 0~3 秒钩子与时间轴骨架..."
                      className="ks-input text-xs leading-relaxed"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingTranscript(false)}
                        className="ks-btn-ghost text-xs py-1.5 px-3"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={reanalyzing || !transcriptDraft.trim()}
                        onClick={() => void handleReanalyzeTranscript()}
                        className="ks-btn-primary text-xs py-1.5 px-4"
                      >
                        {reanalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        保存并重新拆骨架
                      </button>
                    </div>
                  </div>
                ) : showTimestamps && transcript?.segments && transcript.segments.length > 0 ? (
                  <div className="rounded-xl border border-border/80 bg-secondary/25 p-3.5 max-h-80 overflow-y-auto space-y-2">
                    {transcript.segments.map((seg, idx) => (
                      <div key={idx} className="flex items-start gap-3 text-xs">
                        <span className="font-mono text-[11px] text-primary shrink-0 pt-0.5 tabular-nums">
                          {formatSec(seg.start_sec)}
                        </span>
                        <span className="text-foreground/95 leading-relaxed">{seg.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    data-testid="pure-transcript-box"
                    className="rounded-xl border border-border/80 bg-secondary/25 p-4 text-[13px] leading-[1.8] text-foreground/95 whitespace-pre-wrap max-h-80 overflow-y-auto select-text"
                  >
                    {transcript?.text || '暂无文案正文，点击上方「补充文案并重拆」即可粘贴口播稿。'}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'reconstruct' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] to-violet-500/[0.04] p-4 space-y-3.5">
                  <div className="space-y-1">
                    <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <CopyCheck className="w-4 h-4 text-primary" /> 换血不换骨：保留爆款骨架，换成你自己的原创主题
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      系统会自动把这条视频做成画布的「对标节点 (`source`)」并连线到下游策略/分镜，AI 严格保留其节奏与反转结构、彻底替换成你的原创内容。
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-medium text-foreground block">你的新主题 / 想拍什么内容</label>
                    <input
                      value={newTopic}
                      onChange={(e) => setNewTopic(e.target.value)}
                      data-testid="reconstruct-topic-input"
                      placeholder="例如：把这条反转骨架换成「打工人租房避坑实测」或「程序员下班 30 分钟做饭」..."
                      className="ks-input text-xs py-2.5"
                    />
                  </div>

                  {/* Quick adaptation suggestions */}
                  {style.adaptation_suggestions && style.adaptation_suggestions.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-muted-foreground">快捷灵感套壳方向（点击填入）：</div>
                      <div className="flex flex-wrap gap-1.5">
                        {style.adaptation_suggestions.map((sug, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setNewTopic(sug.example_title)}
                            className="text-left px-2.5 py-1 rounded-xl border border-border/80 bg-card hover:border-primary/50 hover:text-primary text-[11px] transition-colors"
                          >
                            {sug.angle}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Platform selector + CTA buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">目标发布平台：</span>
                      <div className="inline-flex rounded-xl border border-border/80 bg-card p-0.5">
                        {PLATFORM_OPTIONS.map((p) => (
                          <button
                            key={p.code}
                            type="button"
                            onClick={() => setTargetPlatform(p.code)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                              targetPlatform === p.code
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {p.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={sendingCanvas}
                        onClick={() => void handleSendToCanvas(activeRef, false)}
                        data-testid="send-benchmark-node-only-btn"
                        className="ks-btn-secondary text-xs py-2 px-3.5 rounded-xl"
                      >
                        <Palette className="w-3.5 h-3.5" /> 仅作对标节点进画布
                      </button>
                      <button
                        type="button"
                        disabled={sendingCanvas}
                        onClick={() => void handleSendToCanvas(activeRef, true)}
                        data-testid="reconstruct-in-canvas-btn"
                        className="ks-btn-primary text-xs py-2 px-4 rounded-xl"
                      >
                        {sendingCanvas ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        带骨架进画布 · AI 套壳生成原创分镜
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. ⭐ 对标学习库 Card Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Bookmark className="w-4 h-4 text-amber-500" /> ⭐ 对标学习库（{refs.length}）
          </h3>
          <span className="text-[11px] text-muted-foreground">
            拆解过的爆款自动沉淀在这里，也可以在自由画布左侧「资产库 → ⭐ 对标库」随时拖入画布
          </span>
        </div>

        {loadingList ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="ks-card h-44 animate-pulse bg-secondary/45" />
            ))}
          </div>
        ) : refs.length === 0 ? (
          <div className="ks-card py-12 text-center text-xs text-muted-foreground">
            还没有拆解过对标视频，在上方粘贴一条 B 站/抖音/小红书链接试试一键提文案与拆骨架吧！
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {refs.map((item) => {
              const isSelected = activeRef?.id === item.id;
              const tags = item.style_analysis?.style_tags || [];
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveRef(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveRef(item);
                    }
                  }}
                  data-testid={`video-ref-card-${item.id}`}
                  className={`ks-card-interactive p-4 flex flex-col justify-between gap-3 cursor-pointer ${
                    isSelected ? 'border-primary ring-2 ring-primary/20' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(item.platform)}`}>
                          {item.platform}
                        </span>
                        {item.duration_text && (
                          <span className="text-[10.5px] text-muted-foreground tabular-nums">{item.duration_text}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteRef(item);
                        }}
                        className="text-muted-foreground/50 hover:text-rose-500 p-1 rounded"
                        title="从学习库移除"
                        aria-label={`移除 ${item.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <h4 className="text-[13px] font-semibold text-foreground leading-snug line-clamp-2">
                      {item.title}
                    </h4>

                    {item.style_analysis?.hook_0_3s?.summary && (
                      <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                        {item.style_analysis.hook_0_3s.summary}
                      </p>
                    )}

                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {tags.slice(0, 4).map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-medium"
                          >
                            #{t.replace(/^#+/, '')}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div
                    className="pt-2.5 border-t border-border/70 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleCopyText(item.transcript?.text || '', `card_${item.id}`)}
                      className="ks-btn-ghost py-1 px-2 text-[11px] rounded-lg"
                    >
                      <Copy className="w-3 h-3" /> {copiedId === `card_${item.id}` ? '已复制' : '复制文案'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRef(item);
                        setDetailTab('reconstruct');
                      }}
                      className="ks-btn-soft py-1 px-2.5 text-[11px] rounded-lg"
                    >
                      <CopyCheck className="w-3 h-3" /> 套壳重构
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
