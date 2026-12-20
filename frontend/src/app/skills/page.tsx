'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Puzzle,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { useCopilot } from '@/components/CopilotContext';
import { SKILL_DISPLAY_META } from '@/lib/v3Types';

export default function SkillsPage() {
  const { skills, agentHealth, toast } = useWorkspace();
  const { setActiveSkill, openCopilot, sendMessage } = useCopilot();
  const [disabledSkills, setDisabledSkills] = useState<string[]>([]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(window.localStorage.getItem('ks_disabled_skills') || '[]');
        if (Array.isArray(saved)) setDisabledSkills(saved);
      } catch {
        // ignore
      }
    }
  }, []);

  const toggleSkill = (name: string) => {
    setDisabledSkills((prev) => {
      const next = prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name];
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ks_disabled_skills', JSON.stringify(next));
      }
      toast(next.includes(name) ? '已暂停自动推荐该技能' : '已启用该技能', 'info');
      return next;
    });
  };

  const handleUseSkill = (skillName: string) => {
    const meta = SKILL_DISPLAY_META[skillName];
    setActiveSkill(skillName);
    openCopilot();
    if (meta?.starterPrompt) {
      void sendMessage(meta.starterPrompt, { skill: skillName });
    }
  };

  const displayList =
    skills.length > 0
      ? skills
      : Object.keys(SKILL_DISPLAY_META).map((name) => ({
          name,
          description: SKILL_DISPLAY_META[name].tagline,
        }));

  const dshOnline = agentHealth?.status === 'ok';

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Puzzle className="w-5 h-5 text-primary" /> 创作技能中心
          </h1>
          <p className="text-xs text-muted-foreground">
            所有创作方法论已沉淀为内置技能，按需自动调度，无需手填复杂表单。
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-card text-xs">
          <span className={`w-2 h-2 rounded-full ${dshOnline ? 'bg-emerald-500 ks-pulse-dot' : 'bg-amber-500'}`} />
          <span className="font-medium text-foreground">
            {dshOnline ? `技能引擎在线 · ${agentHealth?.tools_count || 0} 项工具就绪` : '本地技能目录就绪'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {displayList.map((sk) => {
          const meta = SKILL_DISPLAY_META[sk.name];
          const isEnabled = !disabledSkills.includes(sk.name);
          return (
            <div
              key={sk.name}
              className={`ks-card p-5 flex flex-col justify-between gap-4 transition-opacity ${
                isEnabled ? '' : 'opacity-60'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-9 h-9 rounded-xl bg-gradient-to-br border flex items-center justify-center shrink-0 ${
                        meta?.accent || 'from-primary/15 to-indigo-500/10 text-primary border-primary/20'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">{meta?.title || sk.name}</h2>
                      <div className="text-[11px] font-mono text-muted-foreground">{sk.name}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    onClick={() => toggleSkill(sk.name)}
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                      isEnabled ? 'bg-primary' : 'bg-secondary border border-border'
                    }`}
                    title={isEnabled ? '点击停用' : '点击启用'}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                        isEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-foreground/90 leading-relaxed">
                  {meta?.tagline || sk.description}
                </p>

                {meta?.scenario && (
                  <div className="rounded-xl bg-secondary/45 px-3 py-2 text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground/80">适用场景：</span>
                    {meta.scenario}
                  </div>
                )}
              </div>

              <div className="pt-2.5 border-t border-border/70 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 内置技能
                </span>
                <button
                  type="button"
                  onClick={() => handleUseSkill(sk.name)}
                  className="ks-btn-soft py-1.5 px-3 text-xs rounded-xl"
                >
                  立即调用 <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact Tools Capability Pill Row */}
      {agentHealth?.tools && agentHealth.tools.length > 0 && (
        <div className="ks-card p-4 space-y-2.5">
          <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5 text-primary" /> 助手已连接的创作工具
          </div>
          <div className="flex flex-wrap gap-1.5">
            {agentHealth.tools.map((t) => (
              <span key={t} className="ks-badge bg-secondary/60 border border-border/75 text-muted-foreground font-mono text-[10px]">
                {t}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
