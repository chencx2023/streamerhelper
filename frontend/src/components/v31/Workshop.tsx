'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Camera, ChevronDown, ChevronRight, Play, CheckCheck, PackageOpen, Link2, LockKeyhole, PencilLine, Redo2, RotateCcw, SlidersHorizontal, Undo2 } from 'lucide-react';
import { applyPlan, conflict, duration, fields, framing, framesOf, methods, selected } from '@/lib/v31/planner';
import { labels, type Constraints, type Field, type TopicDraft } from '@/lib/v31/types';
import { platformCodeToCn } from '@/lib/v3Types';
import { useExample } from './ExampleContext';
import { Dialog, Frame, Header, Photo } from './UI';
import { Settings } from './Home';
import { Storyboard, Summary, number } from './Storyboard';

import { formats, genre } from '@/lib/v31/scripts';

const origin = { idea: '一句话想法', blank: '今日灵感', signal: '热点灵感', reference: '视频结构', follow_up: '上期续拍' };
const sourceName = { signal: '原始线索', comment: '示例评论', video: '视频参考', publish: '上期作品' };

function Edit({ draft, initial, close, save }: {
  draft: TopicDraft; initial: Field; close: () => void; save: (draft: TopicDraft) => void;
}) {
  const [values, set] = useState(() => ({ ...draft.content, opening_line: draft.content.opening_line ?? draft.content.promise, on_set: draft.content.on_set ?? draft.content.first_shot }));
  const [meta, mark] = useState(draft.field_meta);
  const { adapter } = useExample();
  const kind = selected(draft)?.storytelling?.kind ?? 'test';
  function change(field: Field, value: string) {
    mark({ ...meta, ['content.' + field]: { source: 'user', locked: true } });
    set({ ...values, [field]: value });
  }
  function submit() {
    const copy = { ...draft, content: values, field_meta: meta };
    const base = adapter.preview(copy, draft.constraints);
    save(applyPlan(copy, base));
    close();
  }
  return <Dialog title="按我的想法改" close={close}>
    <div className="v-body space-y-4">
      <p className="v-note">改动会自动锁定。点「恢复建议」可重新使用本地规则。</p>
      {[initial, ...fields.filter(k => k !== initial)].map(field => {
        const path = 'content.' + field;
        return <div key={field}>
          <div className="v-row mb-1.5">
            <label htmlFor={'edit-' + field}>{field==='proof' && kind!=='test' ? genre[kind][1] : field==='opening_line' && !draft.constraints.voice ? '开场字幕' : labels[field]}</label>
            {meta[path]?.locked && <button className="v-action" onClick={() => {
              mark({ ...meta, [path]: { source: 'local_rule', locked: false } });
              const clean = { ...draft, field_meta: { ...meta, [path]: { source: 'local_rule' as const, locked: false } } };
              set({ ...values, [field]: adapter.preview(clean, draft.constraints).content[field] });
            }}><LockKeyhole size={12}/> 恢复建议</button>}
          </div>
          <textarea rows={2} className="ks-input" id={'edit-' + field} maxLength={600} value={values[field]}
            onChange={e => change(field, e.target.value)}/>
          {field === 'promise' && selected(draft)?.result_prompt && values.promise.trim() && !/[？?]$/.test(values.promise.trim()) &&
            <button className="v-action" onClick={() => change(field, values.promise.trim().replace(/[。！!]+$/, '') + '，实测会是这样吗？')}>
              改成待验证问题
            </button>}
        </div>;
      })}
    </div>
    <div className="v-actions">
      <button onClick={close} className="ks-btn-ghost">取消</button>
      <button disabled={fields.some(k => !values[k].trim())} className="ks-btn-primary" onClick={submit}>保存修改</button>
    </div>
  </Dialog>;
}


function Changes({ draft, target, save }: { draft: TopicDraft; target: Constraints; save: (draft: TopicDraft) => void }) {
  const { adapter, offer } = useExample();
  const [replace, set] = useState<Field[]>([]);
  const plan = adapter.preview(draft, target);
  const next = applyPlan(draft, plan, replace);
  const current = selected(draft)!;
  const changes = fields.filter(k => draft.content[k] !== plan.content[k]);
  const reason = conflict(next);
  const close = () => offer(null);
  const shorter = target.minutes < draft.constraints.minutes;
  return <Dialog title="预览变化" kind="change-modal" close={close}>
    <div className="v-body">
      <div className="change-hero">
        <Frame shot={framesOf(selected(next)!)[0]} label="新开场" wide={target.platform === 'bilibili'}/>
        <div>
          <span className="eyebrow">{platformCodeToCn(target.platform)} · {plan.storytelling?.style || methods[target.method]} · {framing[target.framing]}</span>
          <h3>{next.content.promise}</h3>
          <Summary plan={plan}/>
          <p>{shorter ? plan.scope === current.scope ? '保留当前观察范围，按较短的可用时间拍摄。' : '时间只够记录一个环节，先把能拍到的部分说清楚。完整问题会保留。'
            : draft.constraints.minutes < target.minutes ? '可以跟拍更长的过程，重新核对要收集的证据。'
            : '先对照开场和素材，再决定要不要换拍法。'}</p>
        </div>
      </div>
      <div className="diff">
        <b>观察范围</b><div>{current.scope || '原方案'} → {plan.scope} · {current.shots.length} 镜 → {plan.shots.length} 镜</div>
      </div>
      {framesOf(current)[0].camera !== framesOf(plan)[0].camera && <div className="diff"><b>开场机位</b>
        <div><p className="v-muted">{framesOf(current)[0].camera}</p><p>{framesOf(plan)[0].camera}</p></div></div>}
      {changes.map(k => {
        const lock = draft.field_meta['content.' + k]?.locked;
        return <section className="diff" key={k}>
          <b>{labels[k]}</b>
          <div><p className="v-muted">{draft.content[k]}</p><p>{plan.content[k]}</p>
            {lock && <label className="v-line text-accent-foreground"><input type="checkbox" checked={replace.includes(k)}
              onChange={e => set(e.target.checked ? [...replace, k] : replace.filter(f => f !== k))}/>用新建议替换{labels[k]}（默认保留手改）</label>}
          </div>
        </section>;
      })}
      <details className="v-details"><summary>查看新分镜 <ChevronDown size={16}/></summary>
        <div>{framesOf(selected(next)!).map((s, i) => <p key={s.id}>{number(i+1)}　{s.action} <span className="v-muted">{s.camera}</span></p>)}</div></details>
    </div>
    {reason && <div className="v-warn" role="alert">{reason}
      {reason.includes('缺少电饭锅') && <button className="v-action ml-2" onClick={() => offer({ ...target, minutes: 10 })}>改成备菜问题</button>}
    </div>}
    <div className="v-actions">
      <button className="ks-btn-ghost" onClick={close}>取消</button>
      <button className="ks-btn-primary" disabled={!!reason} onClick={() => { save(next); close(); }}>应用变化</button>
    </div>
  </Dialog>;
}

function Sources({ draft: d, save }: { draft: TopicDraft; save: (draft: TopicDraft) => void }) {
  const { adapter } = useExample();
  function remove(index: number) {
    const ref = d.source_refs[index];
    const copy = { ...d, field_meta: { ...d.field_meta }, source_refs: d.source_refs.filter((_, i) => i !== index) };
    delete copy.field_meta['source_refs.' + ref.record_id];
    if (ref.kind === 'comment' && d.follow_up) copy.follow_up = { ...d.follow_up, basis: 'hypothesis' };
    save(applyPlan(copy, adapter.preview(copy, copy.constraints)));
  }
  return <details className="v-details" open={d.entry_kind === 'follow_up' || undefined}>
    <summary><Link2 size={16}/>来源与完整依据{d.source_refs.length ? ' · ' + d.source_refs.length + ' 条引用' : ' · ' + origin[d.entry_kind]} <ChevronDown size={16}/></summary>
    <div className="space-y-4">
      <p>原始输入 · {d.raw_input}</p>
      {d.decision?.original_question && <p>最初的问题 · {d.decision.original_question}</p>}
      {d.decision?.rationale && <p>当时的判断 · {d.decision.rationale}</p>}
      {d.source_refs.map((r, index) => <div key={r.record_id} className="p-3 rounded-xl bg-secondary/50 space-y-2">
        <div className="v-row">
          <b>{sourceName[r.kind]} · {r.locator}</b>
          {r.kind !== 'publish' && <button className="v-action" onClick={() => remove(index)}>移除引用</button>}
        </div>
        <p>{r.snapshot}</p>
        {r.url && <p className="v-note break-all">{r.url}</p>}
        <p className="v-note">{r.record_id}</p>
        {r.kind === 'signal' && <Link className="v-action" href={'/discover/signal/' + r.record_id}>回看原始出处 <ChevronRight size={14}/></Link>}
      </div>)}
      {d.follow_up && <p>上期 {d.follow_up.past_publish_id} · 保留{d.follow_up.keep}，只改{d.follow_up.change}。</p>}
      {(['audience', 'scene', 'need', 'angle', 'materials', 'approach', 'observe'] as Field[]).map(k =>
        <p key={k}><span className="text-muted-foreground">{labels[k]} · </span>{d.content[k]}</p>)}
      <p className="v-note">未锁定的内容由本地规则建议，结果尚未实拍。</p>
    </div>
  </details>;
}


function why(d: TopicDraft) {
  const ref = d.source_refs.find(r => r.kind === 'comment');
  if (d.follow_up?.basis === 'none') return '暂无反馈 · 从上期没拍到的细节开始。';
  if (d.follow_up?.basis === 'personal') return '自己的续拍计划 · 延续第一期便当日记。';
  if (d.follow_up?.focus === 'retention') return '自己的新假设 · 只换开场，观察前三秒留存。';
  if (d.follow_up) return ref ? '示例评论 · “' + ref.snapshot + '”' : '自己的新假设 · 只有播放记录，暂时没有评论依据。';
  if (d.entry_kind === 'reference') {
    const segments = d.source_refs.map(r => r.structure === 'opening' ? '预期开场' : '现场转折');
    return segments.length ? '借用' + segments.join('和') + '，用自己的实拍回答问题。' : '只用自己的材料和记录。';
  }
  if (d.entry_kind === 'idea') return d.content.audience + ' · ' + d.content.need;
  if (d.entry_kind === 'signal' && !d.source_refs.length) return '自选角度 · 已取消外部引用';
  if (d.decision?.original_question && d.decision.original_question !== d.content.promise) {
    return '当前只看' + d.content.angle + '。最初的问题保留在依据里。';
  }
  return d.decision?.rationale || '用你手边能拍到的细节做一次验证。';
}

export function Workshop() {
  const { records, current: d, adapter, perform, proposed, offer, update, prefs } = useExample();
  const [edit, setEdit] = useState<Field | null>(null);
  const [settings, setSettings] = useState(false);
  const [show, setShow] = useState<'film'|'set'|'play'|null>(null);
  const [typing, write] = useState<{ key: 'promise'|'opening_line'; value: string }|null>(null);
  const [index, setIndex] = useState(0);
  const router = useRouter();
  useEffect(()=>{ setShow(null); write(null); setIndex(0); }, [d?.id]);
  useEffect(()=>{
    if (show || settings || edit || proposed || typing) return;
    const listener = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea,select')) return;
      if (e.key==='ArrowRight' || e.key==='ArrowLeft') {
        const count = d && selected(d)?.shots.length || 1;
        setIndex(i=>Math.min(count-1, Math.max(0,i+(e.key==='ArrowRight'?1:-1))));
      }
    };
    window.addEventListener('keydown', listener);
    return ()=>window.removeEventListener('keydown', listener);
  }, [d, edit, proposed, settings, show, typing]);
  if (!d) return <div className="v-wrap py-16 space-y-4">
    <h1 className="ks-section-title">当前账号没有这份草稿</h1>
    <p>请切换回原账号，或从首页开始新选题。</p><Link href="/" className="ks-btn-primary">回到首页</Link>
  </div>;
  const c = d.constraints;
  const content = d.content;
  const warning = conflict(d);
  const save = (draft: TopicDraft) => perform(() => {
    adapter.save(draft, d.version);
    setIndex(0);
    if (draft.constraints !== c || draft.content.promise !== content.promise) {
      requestAnimationFrame(() => document.querySelector('main')?.scrollTo(0,0));
    }
  });
  const record = records.find(r => r.draft.id === d.id);
  const signal = d.source_refs.find(r => r.kind === 'signal');
  const back = d.entry_kind === 'signal' ? '/discover' : d.entry_kind === 'reference' ? '/discover?tab=imitate'
    : d.entry_kind === 'follow_up' ? '/?from=review' : '/';
  function reselect() {
    const id = d?.decision?.signal_id ?? signal?.record_id;
    if (d?.entry_kind !== 'signal' || !id) return router.push(back);
    const current = prefs.ideas[id];
    if (current || d.decision) {
      update({ ideas: { ...prefs.ideas, [id]: {
        angle: d.decision?.direction === 'own' ? d.content.angle : current?.angle ?? '',
        choice: d.decision?.direction ?? current?.choice,
        need: d.field_meta['content.need']?.locked ? d.content.need : current?.need ?? d.content.need,
        quote: d.source_refs.some(r => r.kind === 'comment'), source: Boolean(signal),
      } } });
    }
    router.push('/discover/signal/' + id);
  }
  const locked = fields.filter(k => d.field_meta['content.' + k]?.locked);
  const plan = selected(d)!;
  const frames = framesOf(plan);
  const onsite = frames.find(s => s.capture_order === 1)!;
  const current = frames[index] ?? frames[0];
  const original = d.decision?.original_question;
  const lines = content.promise.match(/^(.{5,12}，)(.{5,15})$/);
  const kind = plan.storytelling?.kind || 'test';
  const options = kind==='test'?methods:formats(kind);
  const same = onsite === frames[0];
  const ready = d.status === 'ready';
  const accept = () => perform(() => { adapter.confirm(d.id, d.version); setShow('set'); });
  function commit() {
    if (!d || !typing || !typing.value.trim()) return;
    const { key, value } = typing;
    if (value.trim() !== d.content[key]) {
      const copy = { ...d, content: { ...d.content, [key]:value.trim() },
        field_meta:{ ...d.field_meta, ['content.'+key]:{source:'user' as const, locked:true} } };
      save(applyPlan(copy, selected(d)!));
    }
    write(null);
  }
  function startEdit(key: 'promise'|'opening_line') {
    write({key, value:content[key] || frames[0].line});
  }
  const inline = typing && <div className="inline-editor">
    <textarea autoFocus aria-label={typing.key==='promise'?'编辑作品标题':'编辑字幕'} rows={2} value={typing.value}
      onFocus={e=>e.currentTarget.select()} maxLength={typing.key==='promise'?600:96}
      onKeyDown={e=>{ if(e.key==='Escape') write(null); if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); commit(); } }}
      onChange={e=>write({...typing,value:e.target.value})}/>
    <div><button onClick={()=>write(null)}>取消</button><button disabled={!typing.value.trim()} onClick={commit}>保存并锁定</button></div>
  </div>;
  return <>
    <Header title="选题工坊" back={back} actions={<>
      <span key={d.version} className="saved"><CheckCheck size={16}/> {ready?'待拍 · ':''}已保存至本机</span>
      <button disabled={!record?.canUndo || !!typing} className="quiet" onClick={()=>perform(()=>{adapter.undo(d.id,d.version);setIndex(0);})}><Undo2 size={16}/>撤销</button>
      {record?.canRedo && <button className="quiet" disabled={!!typing} onClick={()=>perform(()=>{adapter.redo(d.id,d.version);setIndex(0);})}><Redo2 size={16}/>重做</button>}
      <button className="quiet" onClick={reselect}><RotateCcw size={15}/>重选</button>
    </>}/>
    <div className="v-wrap workshop">
      <div className="studio-grid">
        <div className="studio-title">
          <div className="v-row">
            <span className="eyebrow">{genre[kind][0]}　/　{ready ? '待拍' : origin[d.entry_kind]}</span>
            <button className="quiet" disabled={!!typing} onClick={()=>setEdit('promise')}><PencilLine size={15}/>自己改</button>
          </div>
          {typing?.key==='promise'?inline:<h1 aria-label={content.promise}><button className={content.promise.length>32?'long':''} title="点击修改标题" onClick={()=>startEdit('promise')}>{lines ? <>{lines[1]}<span>{lines[2]}</span></> : content.promise}</button></h1>}
          <p className="origin-note">{why(d)}</p>
        </div>
        <div className="monitor">
          <div className="stage">
            <span className="stage-index"><i/> {number(index+1)}　/　{number(frames.length)}</span>
            <Frame key={current.id} shot={current} label={index?'成片第 '+(index+1)+' 镜':'成片开场'} wide={c.platform==='bilibili'}
              edit={!index ? ()=>startEdit('opening_line'):undefined}/>
            {typing?.key==='opening_line' && inline}
            <button aria-label="播放分镜预演" className="project-play" disabled={!!typing} onClick={()=>setShow('play')}><Play size={17} fill="currentColor"/></button>
            <span className="stage-ratio">{c.platform==='bilibili'?'16:9':'9:16'}　/　静帧示意</span>
          </div>
          <div className="thumbs">{frames.map((f,i)=><button key={f.id} aria-pressed={current===f} disabled={!!typing}
            aria-label={'预演第 '+(i+1)+' 镜'} onClick={()=>setIndex(i)}>
            <Photo tile={f.tile}/><b>{number(i+1)}</b><span>{f.name}</span>
          </button>)}</div>
        </div>
        <div className="studio-notes">
          <section><h2>{genre[kind][1]}<button className="edit-icon" aria-label="修改证明方式" onClick={()=>setEdit('proof')}><PencilLine size={15}/></button></h2>
            <p data-testid="proof">{content.proof}</p>
          </section>
          <section className={same && !index?'onset merged':'shot-notes'} key={current.id}>
            <h2><Camera size={17}/>{index?number(index+1)+'　'+current.name:same?'第一镜 · 现场从这里开始':'成片第一镜'}
              {!index && <button className="edit-icon" aria-label="修改第一镜" onClick={()=>setEdit('first_shot')}><PencilLine size={14}/></button>}</h2>
            <p data-testid="first">{current.action}</p>
            {(!!index || same) && <span>{current.camera}</span>}
          </section>
          {!same && !index && <section className="onset">
            <h2>现场先拍</h2><p>{content.on_set || onsite.action}</p>
          </section>}
          {plan.storyboard && <section className="materials-line"><h2><PackageOpen size={16}/>拍前准备</h2><p>{content.materials}</p></section>}
          {!plan.storyboard && <button className="v-action" onClick={()=>offer(c)}>预览新版拍摄顺序 <ChevronRight size={16}/></button>}
        </div>
        <div className="preferences">
          <div className="studio-controls">
            <div className="switch">{([45,10] as const).map(minutes=>
              <button key={minutes} disabled={!!typing} aria-pressed={c.minutes===minutes} onClick={()=>{if(minutes!==c.minutes) offer({...c,minutes});}}>{minutes} 分钟</button>)}</div>
            <button className="quiet" aria-label="拍摄条件" disabled={!!typing} onClick={()=>setSettings(true)}><SlidersHorizontal size={16}/>{framing[c.framing]} · {platformCodeToCn(c.platform)}</button>
          </div>
          <div className="expression">{Object.entries(options).map(([method,label])=>
            <button key={method} disabled={!!typing} aria-pressed={c.method===method} onClick={()=>{
              if (method!==c.method) offer({...c,method:method as Constraints['method']});
            }}>{label}</button>)}</div>
        </div>
        <div className="studio-confirm">
          {warning && <p className="v-warn" role="alert">{warning}</p>}
          <div className="v-row">
            <span>{frames.length} 镜　·　约 {duration(frames)} 秒</span>
            <button className="ks-btn-secondary" disabled={!!typing} onClick={()=>setShow('film')}><Play size={15}/>预览分镜</button>
            <button className="ks-btn-primary" disabled={!!warning || !!typing} onClick={accept}>{ready?'继续拍摄':'就拍这条'} <ArrowRight size={17}/></button>
          </div>
        </div>
      </div>
      {locked.length > 0 && <p className="v-note flex gap-2 items-center"><LockKeyhole size={14}/>已保护 · {locked.map(k => labels[k]).join('、')}</p>}
      {c.minutes === 10 && original && original !== content.promise && <p className="preserve">留到时间充足时 · {original}
        <button className="v-action" onClick={() => offer({ ...c, minutes: 45 })}>回看完整方案</button></p>}
      <details className="v-details">
        <summary>拍摄材料与发布后观察 <ChevronDown size={16}/></summary>
        <div><p>准备 · {content.materials}</p><p>观察 · {content.observe}</p>{plan.result_prompt && <p>拍完再填 · {plan.result_prompt}</p>}</div>
      </details>
      <Sources draft={d} save={save}/>
      <div className="v-note">已保存至本机 · 版本 {d.version} · 图片为取景示意</div>
    </div>
    {settings && <Settings value={c} advanced close={() => setSettings(false)} submit={target => { setSettings(false); offer(target); }}/>}
    {edit && <Edit draft={d} initial={edit} close={() => setEdit(null)} save={save}/>}
    {proposed && <Changes draft={d} target={proposed} save={save}/>}
    {show && <Storyboard key={show} plan={plan} close={()=>setShow(null)} startOnSet={show==='set'} playFrom={show==='play'?index:undefined} approve={show!=='set' && !ready && !warning ? accept : undefined}/>}
  </>;
}
