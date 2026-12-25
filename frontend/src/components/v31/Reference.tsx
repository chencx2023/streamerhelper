'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Film, Link2, Loader2 } from 'lucide-react';
import { preview, framesOf } from '@/lib/v31/planner';
import type { Source, Seed } from '@/lib/v31/types';
import { useExample } from './ExampleContext';
import { Header, Photo, Frame } from './UI';

const segments = [
  { key: 'opening', label: '开场', seconds: 0, quote: '我以为，桌面上东西越少就越快。', analysis: '先给一个能被推翻的预期，用自己的细节特写开场。' },
  { key: 'turn', label: '转折', seconds: 12, quote: '可真要用笔时，我翻了三个抽屉。', analysis: '把预期和实际操作放在一起，让现场证据推动转折。' },
] as const;

export function Reference({ formatSec }: { formatSec: (sec: number) => string }) {
  const { prefs, update, start } = useExample();
  const video = prefs.video;
  const change = (patch: Partial<typeof video>) => update({ video: { ...video, ...patch } });
  const timer = useRef<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parts = prefs.parts;
  const setParts = (next: string[]) => update({ parts: next });
  const ready = video.stage === 'success' || video.stage === 'pasted';
  const manual = video.stage === 'pasted';
  const lines = video.text.match(/[^。！？?!\n]+[。！？?!]?/g)?.map(s => s.trim()).filter(Boolean) ?? [];
  const available = segments.slice(0, manual ? lines.length : 2);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function extract(fail = false) {
    try {
      const url = new URL(video.link);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      setError('请粘贴以 http 或 https 开头的视频链接。');
      return;
    }
    setError('');
    setBusy(true);
    timer.current = window.setTimeout(() => {
      setBusy(false);
      change({ stage: fail ? 'manual' : 'success' });
    }, 640);
  }
  function reference(id: string): Seed {
    const refs: Source[] = ready ? available.filter(s => parts.includes(s.key)).map(s => {
      const i = segments.indexOf(s);
      return {
        kind: 'video', record_id: id + '-' + s.key, url: video.link.trim(),
        locator: (manual ? '手贴文字 · 第 ' + (i + 1) + ' 句' : '模拟字幕 · ' + formatSec(s.seconds)) + ' · ' + s.label,
        snapshot: manual ? lines[i] : s.quote, structure: s.key,
      };
    }) : [];
    return { entry_kind: 'reference', raw_input: video.topic.trim(), source_refs: refs };
  }
  const plan = video.topic.trim() ? preview(reference('preview'), prefs.constraints, 1) : null;
  const storyboard = plan ? framesOf(plan) : [];
  const pivot = storyboard[Math.floor(storyboard.length/2)];
  const [clip, setClip] = useState(0);
  return <>
    <Header title="拆解参考视频" back="/"/>
    <div className="v-wrap v-reference">
      <section className="v-decision ks-card space-y-4">
        <h1>借个结构，拍自己的故事</h1>
        <p className="v-muted">示例模式不会访问链接。模拟字幕与时间点仅用于演示，不代表原视频内容。</p>
        <label className="v-stack">参考视频链接
          <input className="ks-input" type="url" placeholder="https://…" disabled={busy}
            value={video.link} onChange={e => { setError(''); change({ link: e.target.value, stage: 'link', text: '' }); }}/>
        </label>
        {error && <p className="v-warn" role="alert">{error}</p>}
        {busy ? <div className="v-row"><span role="status" className="v-line"><Loader2 className="animate-spin"/>正在模拟提取字幕…</span>
          <button className="ks-btn-ghost" onClick={() => { clearTimeout(timer.current); setBusy(false); }}>取消</button></div>
          : video.stage === 'link' ? <div className="flex flex-wrap gap-2 items-center">
            <button className="ks-btn-primary" onClick={() => extract()}><Film size={16}/>模拟提取字幕</button>
            <button className="ks-btn-secondary" onClick={() => extract(true)}>模拟无字幕</button>
            <button className="ks-btn-ghost" onClick={() => change({ link: 'https://example.org/video/desk' })}><Link2 size={14}/>填入示例链接</button>
          </div> : video.stage === 'manual' ? <>
            <div className="v-warn" role="alert">未提取到字幕。可以手动贴入文字，或只用自己的材料。 <button className="v-action" onClick={() => extract()}>重试</button></div>
            <label className="v-stack">手动粘贴文字
              <textarea className="ks-input" rows={4} maxLength={1800} value={video.text}
                onChange={e => change({ text: e.target.value })} placeholder="按句或分行，前两句分别作为开场和转折候选…"/>
            </label>
            <button disabled={!lines.length} className="ks-btn-secondary" onClick={() => change({ stage: 'pasted' })}>拆解文字</button>
          </> : <>
            <div className="v-row">
              <b>选择要借的结构</b>
              <button className="v-action" onClick={() => change({ stage: manual ? 'manual' : 'link' })}>重新选择</button>
            </div>
            {available.map((s, i) => <button key={s.key} onClick={() => {
              setClip(i);
              setParts(parts.includes(s.key) ? parts.filter(k => k !== s.key) : [...parts, s.key]);
            }}
              aria-pressed={parts.includes(s.key)} className="v-piece">
              <span aria-hidden="true" className="ref-index">{manual ? '第 ' + (i + 1) + ' 句' : '0' + (i + 1)}</span>
              <span className="space-y-1">
                <b>{s.label} · {manual ? '手贴候选' : formatSec(s.seconds) + ' 模拟字幕'}</b>
                <span className="block break-all">“{manual ? lines[i] : s.quote}”</span>
                <span className="block v-note">{s.analysis}</span>
                {plan && <span className="block ref-answer">↳ {parts.includes(s.key)?'借用':'原方案'}　{(i?pivot:storyboard[0]).line}</span>}
              </span>
              {parts.includes(s.key) && <Check size={17} className="text-primary"/>}
            </button>)}
            <p className="v-muted">只引用选中的结构。{manual && available.length === 1 && '只有一句文字，缺少转折证据。'}结尾用自己的实拍记录回答开头的问题。</p>
          </>}
        {!busy && video.stage !== 'link' && <>
          <label className="v-stack">我想拍的主题
            <input className="ks-input" value={video.topic} onChange={e => change({ topic: e.target.value })} maxLength={140} placeholder="例如，通勤准备或抽屉收纳"/>
          </label>
          <button className="ks-btn-primary" disabled={!video.topic.trim()} onClick={() => start(reference('video-' + crypto.randomUUID()))}>
            {ready && available.some(s => parts.includes(s.key)) ? '借用所选结构' : '只用自己的材料'} <ArrowRight size={15}/>
          </button>
        </>}
      </section>
      <aside className="ref-plan">
        {plan && video.stage !== 'link' && !busy ? <>
          <span className="eyebrow">迁移到你的题材</span>
          <h2>{plan.content.promise}</h2>
          <div className="switch"><button aria-pressed={!clip} onClick={()=>setClip(0)}>开场</button>
            <button aria-pressed={!!clip} onClick={()=>setClip(1)}>转折</button></div>
          <Frame shot={clip?pivot:storyboard[0]} label={clip?'转折预演':'开场预演'} wide={plan.constraints.platform === 'bilibili'}/>
          <p>{(clip?pivot:storyboard[0]).action}</p>
          <p><b>我的表达</b>　{plan.content.proof}</p>
        </> : <>
          <span className="eyebrow">{manual ? '手贴字幕' : '示例拆解'}</span>
          {!manual && <Photo tile={8} className="aspect-video rounded-xl"/>}
          <h2>{manual ? '把原话和你的判断分开' : '桌面越空，开工越快吗？'}</h2>
          <p>{manual ? '按句拆出的开场和转折只是候选。请对照原文选择，别让一句话替原作者表态。'
            : '先展示极简桌面，再拍找不到笔的手。前后落差让观众想知道，整理到底帮了什么忙。'}</p>
          <p className="ref-guidance">把开场换成自己的预期，用一次真实操作检验它。填入主题后可预演。</p>
        </>}
      </aside>
    </div>
  </>;
}
