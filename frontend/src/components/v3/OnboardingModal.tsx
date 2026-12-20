'use client';

import React from 'react';
import {
  ArrowRight,
  CopyCheck,
  Flame,
  MessageCircleHeart,
  Palette,
  Sparkles,
  X,
} from 'lucide-react';

export type OnboardingAction = 'idea' | 'hotspot' | 'imitate' | 'canvas';

interface OnboardingModalProps {
  open: boolean;
  onDismiss: () => void;
  onPick: (action: OnboardingAction) => void;
}

const CARDS: Array<{
  id: OnboardingAction;
  title: string;
  desc: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
  gradient: string;
}> = [
  {
    id: 'idea',
    title: '从聊模糊想法开始',
    desc: '脑子里只有半句灵感？助手用 1~2 个大白话反问帮你理清角度与开头。',
    badge: '最推荐',
    icon: MessageCircleHeart,
    gradient: 'from-violet-500/18 via-indigo-500/10 to-transparent',
  },
  {
    id: 'hotspot',
    title: '从实时热点开始',
    desc: '逛全网真实图文与高赞热评，专挑「素人/低粉爆款」一键转成你的选题。',
    badge: '追热点',
    icon: Flame,
    gradient: 'from-orange-500/18 via-rose-500/10 to-transparent',
  },
  {
    id: 'imitate',
    title: '从爆款复刻开始',
    desc: '丢进一条喜欢的爆款视频或链接，拆解节奏骨架，套壳换入你的新主题。',
    badge: '学爆款',
    icon: CopyCheck,
    gradient: 'from-pink-500/18 via-fuchsia-500/10 to-transparent',
  },
  {
    id: 'canvas',
    title: '从自由画布开始',
    desc: '打开自由节点画布，和右侧 AI 副驾驶一边聊一边把分镜一点点搭出来。',
    badge: '搭分镜',
    icon: Palette,
    gradient: 'from-sky-500/18 via-cyan-500/10 to-transparent',
  },
];

export function OnboardingModal({ open, onDismiss, onPick }: OnboardingModalProps) {
  if (!open) return null;

  return (
    <div
      className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[3px] p-4"
      onClick={onDismiss}
    >
      <div
        className="ks-animate-in w-full max-w-2xl rounded-3xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="欢迎来到爆点内核工坊"
      >
        <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-medium">
              <Sparkles className="w-3.5 h-3.5" /> 欢迎来到爆点内核工坊
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              今天想从哪种方式开始创作？
            </h2>
            <p className="text-xs text-muted-foreground">
              不用填复杂表格，选一个顺手的入口直接开聊，AI 会在过程中慢慢记住你的风格。
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="ks-btn-ghost p-1.5 rounded-xl shrink-0"
            aria-label="关闭引导"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onPick(card.id)}
                className={`group relative text-left rounded-2xl border border-border/85 bg-gradient-to-br ${card.gradient} bg-card p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-lg`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="w-10 h-10 rounded-xl bg-card border border-border/80 shadow-sm flex items-center justify-center text-primary">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="ks-badge bg-card/85 border border-border/75 text-muted-foreground text-[10px]">
                    {card.badge}
                  </span>
                </div>
                <div className="text-sm font-semibold text-foreground mb-1 flex items-center justify-between">
                  <span>{card.title}</span>
                  <ArrowRight className="w-4 h-4 text-muted-foreground opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-primary transition-all" />
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{card.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="px-6 py-3.5 border-t border-border/75 bg-secondary/25 flex items-center justify-between">
          <span className="text-[11px] text-muted-foreground">之后随时可在左侧栏切换画布、热点与技能</span>
          <button
            type="button"
            onClick={onDismiss}
            className="ks-btn-ghost text-xs py-1.5 px-3 text-muted-foreground hover:text-foreground"
          >
            跳过，直接开始
          </button>
        </div>
      </div>
    </div>
  );
}
