'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlipHorizontal2,
  GitBranch,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Type,
  Video,
  X,
} from 'lucide-react';
import { CanvasGraphDetail, SHOT_ROLE_META } from '@/lib/v3Types';
import { buildOrderedShotSequence } from '@/components/canvas/layout';

interface TeleprompterModalProps {
  open: boolean;
  graph: CanvasGraphDetail | null;
  onClose: () => void;
}

export function TeleprompterModal({ open, graph, onClose }: TeleprompterModalProps) {
  const [branchChoices, setBranchChoices] = useState<Record<string, string>>({});
  const [playing, setPlaying] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [fontSize, setFontSize] = useState(46); // px: 28 ~ 74
  const [charsPerSec, setCharsPerSec] = useState(4.2); // 3.5 ~ 5.0 字/秒
  const [mirrored, setMirrored] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [activeShotIdx, setActiveShotIdx] = useState(0);
  const [progressPct, setProgressPct] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const shotRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const scrollPosRef = useRef<number>(0);
  const programmaticScrollRef = useRef<boolean>(false);

  const { orderedShots, branchForks } = useMemo(() => {
    if (!graph) return { orderedShots: [], branchForks: [] };
    return buildOrderedShotSequence(graph.nodes, graph.edges, branchChoices);
  }, [graph, branchChoices]);

  const totalChars = useMemo(
    () =>
      orderedShots.reduce(
        (sum, s) => sum + String(s.data?.spoken || '').replace(/\s+/g, '').length,
        0
      ),
    [orderedShots]
  );

  const estimatedTotalSec = Math.max(1, Math.round(totalChars / charsPerSec));

  const syncActiveShotFromScroll = useCallback((isProgrammatic = false) => {
    const scroller = scrollerRef.current;
    if (!scroller || orderedShots.length === 0) return;

    if (!isProgrammatic && !programmaticScrollRef.current && Math.abs(scroller.scrollTop - scrollPosRef.current) > 2) {
      scrollPosRef.current = scroller.scrollTop;
    }

    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const effectiveTop = isProgrammatic ? scrollPosRef.current : scroller.scrollTop;
    setProgressPct(Math.min(100, Math.max(0, Math.round((effectiveTop / maxScroll) * 100))));

    // Reading eye-line sits at 28% from top of the scroll viewport
    const eyeLineY = effectiveTop + scroller.clientHeight * 0.28;
    let found = 0;
    for (let i = 0; i < orderedShots.length; i++) {
      const el = shotRefs.current[i];
      if (!el) continue;
      if (el.offsetTop <= eyeLineY + 24) {
        found = i;
      } else {
        break;
      }
    }
    setActiveShotIdx(found);
  }, [orderedShots.length]);

  const resetToStart = useCallback(() => {
    setPlaying(false);
    setCountdown(null);
    setActiveShotIdx(0);
    setProgressPct(0);
    scrollPosRef.current = 0;
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
    }
  }, []);

  const togglePlay = useCallback(() => {
    setCountdown(null);
    setPlaying((v) => !v);
  }, []);

  const startWithCountdown = useCallback(() => {
    setPlaying(false);
    setCountdown(3);
  }, []);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      setPlaying(true);
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 900);
    return () => clearTimeout(t);
  }, [countdown]);

  // Reset on open
  useEffect(() => {
    if (open) {
      resetToStart();
    } else {
      setPlaying(false);
      setCountdown(null);
    }
  }, [open, resetToStart]);

  // Calibrated requestAnimationFrame smooth scrolling (based on active shot's char count & charsPerSec!)
  useEffect(() => {
    if (!open || !playing) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = 0;
      return;
    }

    if (scrollerRef.current) {
      scrollPosRef.current = scrollerRef.current.scrollTop;
    }

    const tick = (now: number) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;

      if (!lastTsRef.current) {
        lastTsRef.current = now;
      }
      const dtSec = Math.min(0.1, (now - lastTsRef.current) / 1000);
      lastTsRef.current = now;

      // Determine pixel velocity from the current shot's DOM height and char count
      const eyeLineY = scrollPosRef.current + scroller.clientHeight * 0.28;
      let curIdx = 0;
      for (let i = 0; i < orderedShots.length; i++) {
        const el = shotRefs.current[i];
        if (el && el.offsetTop <= eyeLineY + 24) {
          curIdx = i;
        }
      }
      const curEl = shotRefs.current[curIdx];
      const curShot = orderedShots[curIdx];
      const spokenLen = Math.max(
        6,
        String(curShot?.data?.spoken || '').replace(/\s+/g, '').length
      );
      const shotDurationSec = Math.max(1.5, spokenLen / charsPerSec);
      const pxHeight = curEl ? Math.max(80, curEl.offsetHeight + 48) : fontSize * 3.5;
      const pxPerSec = pxHeight / shotDurationSec;

      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (scrollPosRef.current >= maxScroll - 2) {
        setPlaying(false);
        setProgressPct(100);
        return;
      }

      // Accumulate in floating point so slow speeds & high-refresh monitors never stall on integer scrollTop rounding
      scrollPosRef.current = Math.min(maxScroll, scrollPosRef.current + pxPerSec * dtSec);
      programmaticScrollRef.current = true;
      scroller.scrollTop = scrollPosRef.current;
      syncActiveShotFromScroll(true);
      programmaticScrollRef.current = false;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, playing, orderedShots, charsPerSec, fontSize, syncActiveShotFromScroll]);

  // Keyboard shortcuts: Space pause/resume, Esc exit, Up/Down speed, +/- font size, R reset
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCharsPerSec((s) => Math.min(5.0, Math.round((s + 0.1) * 10) / 10));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCharsPerSec((s) => Math.max(3.5, Math.round((s - 0.1) * 10) / 10));
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setFontSize((f) => Math.min(76, f + 4));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setFontSize((f) => Math.max(28, f - 4));
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetToStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, togglePlay, onClose, resetToStart]);

  // Sync native fullscreen indicator
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Some embedded/headless browsers block native fullscreen; our fixed inset-0 overlay still works!
    }
  };

  if (!open || !graph) return null;

  const currentShot = orderedShots[activeShotIdx] || orderedShots[0];
  const curData = (currentShot?.data || {}) as Record<string, unknown>;
  const curRoleMeta = SHOT_ROLE_META[String(curData.role || 'setup')] || SHOT_ROLE_META.setup;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="开拍提词器"
      data-testid="teleprompter-modal"
      className="fixed inset-0 z-[100] bg-[#07080d] text-zinc-100 flex flex-col overflow-hidden"
    >
      {/* Top Studio HUD (Always synced to current shot & camera action) */}
      <header className="px-5 py-3 border-b border-white/10 bg-[#0d0f18]/95 backdrop-blur-xl shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 transition-colors"
            >
              <X className="w-3.5 h-3.5" /> 退出提词器
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <span
                data-testid="teleprompter-current-shot"
                className={`px-2.5 py-1 rounded-lg bg-gradient-to-r ${curRoleMeta.accentCls} text-white text-xs font-bold tabular-nums shrink-0`}
              >
                第 {String(curData.shotIndex ?? activeShotIdx + 1)} / {orderedShots.length} 镜 · {curRoleMeta.label}
              </span>
              {Boolean(curData.branchLabel) && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 text-[11px] font-medium shrink-0">
                  {String(curData.branchLabel)}
                </span>
              )}
              <span className="hidden md:inline text-xs text-zinc-400 truncate max-w-[240px]">
                {graph.title}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* AB Branch Switcher inside Teleprompter */}
            {branchForks.map((fork) => {
              const selectedId = branchChoices[fork.parentShotId] || fork.options[0]?.nodeId;
              return (
                <div
                  key={fork.parentShotId}
                  className="inline-flex items-center gap-1 bg-white/8 border border-white/10 rounded-xl p-0.5 text-[11px]"
                >
                  <GitBranch className="w-3 h-3 text-amber-400 ml-1.5" />
                  {fork.options.map((opt) => (
                    <button
                      key={opt.nodeId}
                      type="button"
                      onClick={() =>
                        setBranchChoices((prev) => ({
                          ...prev,
                          [fork.parentShotId]: opt.nodeId,
                        }))
                      }
                      className={`px-2 py-0.5 rounded-lg transition-colors ${
                        selectedId === opt.nodeId
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              );
            })}

            <span className="text-xs text-zinc-400 tabular-nums">
              约 {estimatedTotalSec} 秒 · {progressPct}%
            </span>

            <button
              type="button"
              onClick={() => void toggleNativeFullscreen()}
              className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors"
              title={isNativeFullscreen ? '退出全屏' : '浏览器全屏'}
              aria-label="切换全屏"
            >
              {isNativeFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Live Camera Action & Screen Text Cue Strip */}
        {currentShot && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.06] border border-white/10 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Video className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="text-zinc-400 shrink-0">画面动作：</span>
              <span
                data-testid="teleprompter-current-camera"
                className="text-white font-medium truncate"
              >
                {String(curData.camera || '自然面对镜头口播')}
              </span>
            </div>
            {Boolean(curData.screenText) && (
              <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-200 border border-indigo-400/25 shrink-0">
                <Type className="w-3.5 h-3.5" />
                <span>{String(curData.screenText)}</span>
              </div>
            )}
            {Boolean(curData.tips) && (
              <span className="hidden lg:inline text-[11px] text-amber-300/90 shrink-0">
                💡 {String(curData.tips)}
              </span>
            )}
          </div>
        )}

        {/* Thin Progress Line */}
        <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 via-violet-400 to-emerald-400 transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Teleprompter Scrolling Stage */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {/* Eye-Line Guide Bar (positioned near top ~28% for natural webcam eye contact) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 right-0 top-[28%] z-10 flex items-center"
        >
          <div className="w-3 h-3 -ml-1 rotate-45 bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.85)] shrink-0" />
          <div className="flex-1 h-[1.5px] bg-gradient-to-r from-rose-500/70 via-indigo-400/25 to-rose-500/70" />
          <div className="w-3 h-3 -mr-1 rotate-45 bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.85)] shrink-0" />
        </div>

        {/* 3-2-1 Countdown Overlay */}
        {countdown !== null && (
          <div className="absolute inset-0 z-20 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
            <div className="text-8xl font-black text-indigo-400 tabular-nums animate-pulse">
              {countdown}
            </div>
            <div className="text-sm text-zinc-300">看准摄像头，准备开拍...</div>
          </div>
        )}

        {/* Scrolling Script Container */}
        <div
          ref={scrollerRef}
          onScroll={() => syncActiveShotFromScroll(false)}
          data-testid="teleprompter-stage"
          className={`h-full overflow-y-auto px-6 sm:px-14 transition-transform duration-200 ${
            mirrored ? 'scale-x-[-1]' : ''
          }`}
        >
          <div className="max-w-4xl mx-auto pt-[26vh] pb-[65vh] space-y-12">
            {orderedShots.length === 0 ? (
              <div className="text-center text-zinc-400 text-lg py-20">
                当前画布还没有可提词的分镜台词，先在画布里生成分镜吧。
              </div>
            ) : (
              orderedShots.map((shot, idx) => {
                const d = (shot.data || {}) as Record<string, unknown>;
                const isActive = idx === activeShotIdx;
                const isPast = idx < activeShotIdx;
                const roleMeta = SHOT_ROLE_META[String(d.role || 'setup')] || SHOT_ROLE_META.setup;
                const spokenText = String(d.spoken || '').trim();

                return (
                  <div
                    key={shot.id}
                    ref={(el) => {
                      shotRefs.current[idx] = el;
                    }}
                    onClick={() => {
                      const scroller = scrollerRef.current;
                      const el = shotRefs.current[idx];
                      if (scroller && el) {
                        const targetTop = Math.max(0, el.offsetTop - scroller.clientHeight * 0.26);
                        scrollPosRef.current = targetTop;
                        scroller.scrollTo({
                          top: targetTop,
                          behavior: 'smooth',
                        });
                      }
                      setActiveShotIdx(idx);
                    }}
                    className={`cursor-pointer rounded-2xl px-6 py-5 transition-all duration-200 ${
                      isActive
                        ? 'bg-white/[0.06] ring-1 ring-indigo-400/40 text-white'
                        : isPast
                        ? 'opacity-35 hover:opacity-70 text-zinc-300'
                        : 'opacity-70 hover:opacity-95 text-zinc-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 mb-3 text-sm font-medium text-indigo-300">
                      <span>
                        第 {String(d.shotIndex ?? idx + 1)} 镜 · {roleMeta.label}（{String(d.durationSec ?? 5)}秒）
                      </span>
                      {Boolean(d.camera) && (
                        <span className="text-zinc-400 text-xs font-normal">
                          · 画面：{String(d.camera)}
                        </span>
                      )}
                    </div>
                    <p
                      style={{ fontSize: `${fontSize}px`, lineHeight: 1.5 }}
                      className="font-semibold tracking-wide break-words"
                    >
                      {spokenText || '（本镜无口播，按画面动作拍摄）'}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Studio Control Deck */}
      <footer className="px-5 py-3.5 border-t border-white/10 bg-[#0d0f18]/95 backdrop-blur-xl shrink-0">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
          {/* Play / Pause / Reset */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              data-testid="teleprompter-play-toggle"
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold transition-all ${
                playing
                  ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                  : 'bg-indigo-500 text-white hover:bg-indigo-400 shadow-lg shadow-indigo-500/30'
              }`}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{playing ? '暂停（空格）' : '开始滚动（空格）'}</span>
            </button>

            <button
              type="button"
              onClick={startWithCountdown}
              className="px-3.5 py-2.5 rounded-full bg-white/8 hover:bg-white/15 text-xs font-medium text-zinc-200 transition-colors"
            >
              3秒倒计时开拍
            </button>

            <button
              type="button"
              onClick={resetToStart}
              className="p-2.5 rounded-full bg-white/8 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors"
              title="回到第 1 镜 (R)"
              aria-label="回到开头"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          {/* Sliders: Speed (3.5~5.0 字/秒) & Font Size & Mirror */}
          <div className="flex flex-wrap items-center gap-5 text-xs">
            {/* Speaking Speed */}
            <label className="flex items-center gap-2.5">
              <span className="text-zinc-400 shrink-0">语速</span>
              <input
                type="range"
                min={3.5}
                max={5.0}
                step={0.1}
                value={charsPerSec}
                onChange={(e) => setCharsPerSec(parseFloat(e.target.value))}
                aria-label="提词语速"
                className="w-28"
              />
              <span
                data-testid="teleprompter-speed-label"
                className="w-16 text-right font-semibold text-indigo-300 tabular-nums"
              >
                {charsPerSec.toFixed(1)} 字/秒
              </span>
            </label>

            {/* Font Size */}
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">字号</span>
              <button
                type="button"
                onClick={() => setFontSize((f) => Math.max(28, f - 4))}
                className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 flex items-center justify-center"
                aria-label="减小字号"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span
                data-testid="teleprompter-font-label"
                className="w-11 text-center font-semibold text-zinc-200 tabular-nums"
              >
                {fontSize}px
              </span>
              <button
                type="button"
                onClick={() => setFontSize((f) => Math.min(76, f + 4))}
                className="w-7 h-7 rounded-lg bg-white/8 hover:bg-white/15 flex items-center justify-center"
                aria-label="增大字号"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Mirror Flip */}
            <button
              type="button"
              onClick={() => setMirrored((m) => !m)}
              data-testid="teleprompter-mirror-btn"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                mirrored
                  ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200'
                  : 'bg-white/6 border-white/15 text-zinc-300 hover:bg-white/12'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              <span>{mirrored ? '镜像已开' : '镜像翻转'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
