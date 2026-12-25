'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Bookmark, Check, PencilLine, TrendingUp } from 'lucide-react';
import { briefs, commentRef, signalRef, trend, type Signal } from '@/lib/v31/signals';
import { costs, stories } from '@/lib/v31/stories';
import type { Source } from '@/lib/v31/types';
import { useExample } from './ExampleContext';
import { Dialog, Photo, Frame } from './UI';

export function Favorite({ id }: { id: string }) {
  const { prefs, update } = useExample();
  const saved = prefs.saved.includes(id);
  return <button className="quiet" aria-pressed={saved} onClick={() => update({
    saved: saved ? prefs.saved.filter(s => s !== id) : [id, ...prefs.saved],
  })}><Bookmark size={16} fill={saved ? 'currentColor' : 'none'}/>{saved ? '取消收藏' : '收藏'}</button>;
}

export function Detail({ signal: s }: { signal: Signal }) {
  const router = useRouter();
  const { prefs, update, start } = useExample();
  const brief = briefs[s.id];
  const picks = useRef<HTMLElement>(null);
  const [clip, selectClip] = useState(0);
  const [editing, edit] = useState(false);
  const current = prefs.ideas[s.id] ?? { angle: '', need: s.need, quote: !!s.comment };
  const suggested = brief.options.find(k => costs[k] <= (prefs.cost === '10 分钟内' ? 10 : prefs.constraints.minutes)) ?? brief.options[0];
  const key = current.choice ?? (current.angle ? 'own' : suggested);
  const own = key === 'own';
  const frames = own ? [] : stories[key].frames;
  const scene = frames[clip] || frames[0];
  const title = own ? current.angle.trim() : stories[key].title;
  const change = (patch: Partial<typeof current>) => update({ ideas: { ...prefs.ideas, [s.id]: { ...current, ...patch } } });
  const close = () => router.push('/discover', { scroll: false });
  const cite = current.source !== false;
  function create() {
    const source_refs: Source[] = cite ? [signalRef(s)] : [];
    if (current.quote && s.comment) source_refs.push(commentRef(s));
    start({ entry_kind: 'signal', raw_input: own ? title : s.title,
      angle: own ? title : undefined, need: current.need !== s.need ? current.need.trim() : undefined,
      decision: { direction: key, signal_id: s.id, topic: s.title, original_question: title,
        rationale: (current.need !== s.need ? '我的判断' : '推断') + ' · ' + current.need + '。' +
          (own ? '我想自己验证。' : key === 'whole' ? brief.transfer : stories[key].opening + '。') },
      source_refs }, { minutes: costs[key] ?? prefs.constraints.minutes });
  }
  return <Dialog title="爆点详情" kind="opportunity" close={close}>
    <div className="op-body v-body">
      <section className="op-evidence">
        <div className="v-row"><span className="eyebrow">原作事实 · 本地样本 #{s.id}</span><Favorite id={s.id}/></div>
        <div className="op-context">
          <div className="op-cover"><Photo tile={s.tile}/></div>
          <div>
            <p className="v-note">{s.source} · {s.platform} · {s.time}</p>
            <h1>{s.title}</h1>
            <p>{s.event}</p>
          </div>
        </div>
        <div className="v-row op-metric">
          {s.trend ? <span><TrendingUp size={16}/>{trend(s)}</span> : <span>单条作品 · 暂无趋势样本</span>}
          <button className="quiet" aria-pressed={cite} onClick={() => change({ source: !cite })}>{cite ? '移除原作引用' : '引用原作'}</button>
        </div>
        <div className={'op-quote' + (s.comment && !current.quote ? ' detached' : '')}>
          {s.comment ? <>
            <div className="v-row"><b>示例评论 · {s.id}-c1</b><button className="quiet" aria-pressed={current.quote} onClick={() => change({ quote: !current.quote })}>
              {current.quote ? '移除评论引用' : '恢复评论引用'}</button></div>
            <blockquote>“{s.comment}”</blockquote>
            {!current.quote && <p className="v-note">已取消，不会作为观众原话带入选题。</p>}
          </> : <>
            {brief.search && <><b>示例搜索词 · 本地样本</b><blockquote>“{brief.search}”</blockquote></>}
            <p className="v-note">没有可引用的评论，需求仍需验证。</p>
          </>}
        </div>
        <div className="v-row">
          <h2>为什么值得借鉴</h2>
          <button className="quiet" onClick={() => edit(!editing)}><PencilLine size={15}/>{editing ? '收起修改' : '修改解读'}</button>
        </div>
        <p>{brief.scene}。{s.emotion}</p>
        {editing ? <label className="v-stack">观众需求 · 我的解读
          <textarea className="ks-input" maxLength={120} value={current.need} onChange={e => change({ need: e.target.value })}/>
        </label> : <p><b>{current.need === s.need ? '推断' : '我的判断'}</b>　{current.need}。</p>}
        <details className="read-more"><summary>原作结构与迁移</summary><p>{s.structure}</p><p>{brief.transfer}</p></details>
        <p><b>还没回答</b>　{brief.gap}</p>

      </section>
      <section className="op-pick" ref={picks}>
        <h2>换你来拍</h2>
        {scene && <div className="op-preview">
          <Frame shot={scene} label={'0'+(clip+1)}/>
          <section>
            <span className="eyebrow">{clip ? scene.name : '开场预演'}　·　{scene.film_seconds} 秒</span>
            <p>{scene.action}</p>
            <div>{frames.map((f,i)=><button key={f.id} onClick={()=>selectClip(i)}
              aria-pressed={i===clip} aria-label={'角度预演第 '+(i+1)+' 镜'}><Photo tile={f.tile}/></button>)}</div>
          </section>
        </div>}
        {brief.options.map((k,i) => {
          const st = stories[k];
          return <button className="angle-row" key={k} aria-pressed={key === k} aria-label={st.angle}
            onClick={() => { selectClip(0); change({ choice: k }); }}>

            <span>
              <span className="v-row"><b>{'ABC'[i]}　{st.angle}</b><span>{costs[k]} 分钟</span></span>
              <strong>{st.title}</strong>
              {key===k && <span className="op-action">{st.proof}</span>}
            </span>
            <i>{key === k && <Check size={14}/>}</i>
          </button>;
        })}
        <label className={'op-own' + (own ? ' chosen' : '')}><PencilLine size={17}/>
          <input aria-label="自写创作角度" value={current.angle} placeholder="或者，写下我自己的问题…" maxLength={80}
            onClick={() => change({ choice: 'own' })} onKeyDown={e => { if (e.key === 'Enter') change({ choice: 'own' }); }}
            onChange={e => change({ angle: e.target.value, choice: 'own' })}/>
        </label>
      </section>
    </div>
    <div className="v-actions">
      <p className="mobile-direction" aria-live="polite">{title ? '已选 · ' + title : '写下问题后就可以预演'}</p>
      <button className="ks-btn-ghost" onClick={close}>返回广场</button>
      <button className="quiet jump-pick" onClick={() => {
        picks.current?.scrollIntoView({ block: 'start' });
        picks.current?.querySelector<HTMLButtonElement>('.angle-row')?.focus({ preventScroll: true });
      }}>{brief.options.length} 个角度</button>
      <span className="v-note ml-auto">{own ? '自选角度' : stories[key].angle} · {costs[key] ?? prefs.constraints.minutes} 分钟</span>
      <button disabled={!title || !current.need.trim()} className="ks-btn-primary" onClick={create}>用这个角度 <ArrowRight size={16}/></button>
    </div>
  </Dialog>;
}
