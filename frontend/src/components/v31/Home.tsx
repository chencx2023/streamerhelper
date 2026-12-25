'use client';

import { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, ChevronRight, Bookmark, Compass, History, PenLine,
  Link2, SlidersHorizontal, RefreshCw, ChevronDown, MinusCircle, Check, Video } from 'lucide-react';
import { useWorkspace } from '../WorkspaceContext';
import { useExample } from './ExampleContext';
import { Choices, Dialog, Photo } from './UI';
import { framesOf, selected, duration } from '@/lib/v31/planner';
import { costs, stories } from '@/lib/v31/stories';
import { commentRef, signalRef, signals } from '@/lib/v31/signals';
import { cooker } from '@/lib/v31/samples';
import { PLATFORM_OPTIONS } from '@/lib/v3Types';
import type { Constraints } from '@/lib/v31/types';

import { genre, forms } from '@/lib/v31/scripts';
import { publications, Review, type ReviewKey } from './Review';

export function Settings({ value, submit, close, advanced = false }: {
  value: Constraints; submit: (v: Constraints) => void; close: () => void; advanced?: boolean;
}) {
  const [c, set] = useState(value);
  return <Dialog title="拍摄条件" close={close}>
    <div className="v-body space-y-5">
      <div className="v-stack">能拍多久？
        <Choices choices={[[45, '45 分钟'], [10, '10 分钟']]} value={c.minutes} choose={minutes => set({ ...c, minutes })}/>
      </div>
      <div className="v-stack">怎么出镜？
        <Choices choices={[['hands', '只拍手'], ['face', '可以露脸']]} value={c.framing} choose={framing => set({ ...c, framing })}/>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="v-choice" aria-pressed={!c.voice} onClick={() => set({...c, voice:!c.voice})}>{!c.voice && <Check size={15}/>}不录口播</button>
        <button className="v-choice" aria-pressed={c.support === false} onClick={() => set({...c, support:c.support === false})}>{c.support === false && <Check size={15}/>}没有支架</button>
      </div>
      <label className="v-stack">手边的材料
        <input className="ks-input" maxLength={100} value={c.materials} onChange={e => set({ ...c, materials: e.target.value })}/>
      </label>
      <div className="v-stack">发布平台
        <Choices choices={PLATFORM_OPTIONS.map(p => [p.code, p.cnName] as const)} value={c.platform} choose={platform => set({ ...c, platform })}/>
      </div>
    </div>
    <div className="v-actions"><button className="ks-btn-ghost" onClick={close}>取消</button>
      <button className="ks-btn-primary" disabled={!c.materials.trim()} onClick={() => submit(c)}>{advanced ? '预览变化' : '保存条件'}</button>
    </div>
  </Dialog>;
}

const picks: Record<string, { tile: number; why: string; signal?: string; short?: string }> = {
  emotion: { tile:34, why:'只拍手和一碗面，让钥匙声接上汤沸的声音。', short:'回家已经九点了，\n我还是给自己做了顿饭。' },
  knowledge: { tile:41, why:'用通勤包、盒盖和说明书示范。', short:'选饭盒前，\n先想清楚三件事。' },
  personal: { tile:47, why:'用第一天的旧照对照今天的饭盒。', short:'带饭一个月后，\n我放弃了精致便当。' },
  late: { tile:36, why:'只拍进门、开灯和拿起番茄的手。' },
  fit: { tile:42, why:'拿包试装，拍到拉链合上。' },
  simple: { tile:50, why:'一张旧照，接上收起模具的手。' },
  count: { tile: 33, why: '手边有电饭锅和手机，今晚给明天备饭时，就能补上原作没拍的水槽。', signal: 'one-pot' },
  prep: { tile: 1, why: '一块案板就能开始，切完菜就收工，不必等饭熟。', signal: 'prep' },
  scissors: { tile: 12, why: '等量两份葱，换一种工具，看看要洗几件。', signal: 'scissors' },
  drawer: { tile: 21, why: '不用过往作品。用手机记录同一个抽屉调整前后，看看手要多挪几次。', signal: 'drawer' },
  access: { tile: 22, why: '不用先收拾。打开抽屉，拍一次真实的翻找。', signal: 'drawer' },
  platform: { tile: 7, why: '等下一班车时顺手记下时间，镜头避开路人。', signal: 'train' },
  ride: { tile: 30, why: '下一趟地铁就能拍。用手机把平时凭感觉估的时间分成两段。', signal: 'train' },
  tidy: { tile: 8, why: '把手机架在桌边，记一次真实的开工准备时间。', signal: 'desk' },
};
function Projects({ full=false }: { full?: boolean }) {
  const { records, update } = useExample();
  const { activeAccountId } = useWorkspace();
  const [tab, choose] = useState('全部');
  const published = activeAccountId === 'lunch' ? Object.keys(publications) as ReviewKey[] : [];
  const ordered = [...records].sort((a,b) => Number(b.draft.status === 'ready')-Number(a.draft.status === 'ready'));
  const shown = ordered.filter(({draft:d}) => tab==='全部' || tab===(d.status==='ready'?'待拍':'草稿'));
  const history = ['全部','已发布'].includes(tab) ? published : [];
  const count = full ? shown.length : Math.min(3,shown.length);
  if (!full && !ordered.length && !published.length) return null;
  return <section className={'continue'+(full ? ' library' : '')}>
    <div className="section-line">{full ? <h1>我的作品</h1> : <h2>继续创作</h2>}
      {full ? <Link href="/" className="ks-btn-primary"><PenLine size={17}/>新建选题</Link> : <Link href="/?view=works" className="quiet">全部作品 <ChevronRight size={16}/></Link>}
    </div>
    {full && <div className="under-tabs">{['全部','待拍','草稿','已发布'].map(t=><button key={t} aria-pressed={t===tab} onClick={()=>choose(t)}>{t}</button>)}</div>}
    <div className="projects">
      {shown.slice(0,count).map(({draft:d}) => {
        const ready = d.status === 'ready';
        const fs = framesOf(selected(d)!);
        return <Link href={'/topics/'+d.id} key={d.id} title={d.content.promise}>
          {full && fs.length>=3 && fs.some(f=>f.tile>=0) ? <div className="project-reel">
            {[fs[0],fs[Math.floor(fs.length/2)],fs[fs.length-1]].map(f=><Photo key={f.id} tile={f.tile}/>)}
          </div> : <Photo tile={fs[0].tile}/>}
          <div><span className={ready?'go':''}>{ready?'待拍作品':'选题草稿'}　·　{fs.length} 镜　{duration(fs)} 秒</span>
            <b>{d.content.promise}</b><p>{ready?d.content.on_set:'继续编辑 · 第 '+d.version+' 版'}</p></div>
          <ArrowUpRight/>
        </Link>;
      })}
      {history.slice(0,full ? undefined : 3-count).map(k => <Link key={k} href="/?from=review" onClick={() => update({review:k})}>
        <Photo tile={publications[k].tile}/><div><span>已发布　·　{publications[k].fact}</span><b>{publications[k].title}</b>
          <p>{k==='comment'?'评论追问 · 换厨房剪能少洗一件吗？':'查看复盘与续拍建议'}</p></div><ArrowUpRight/></Link>)}
    </div>
    {!count && !history.length && <div className="empty-space"><Video/><h2>还没有{tab==='全部'?'作品':tab+'作品'}</h2><Link className="v-action" href="/">从一句话开始 <ArrowRight size={16}/></Link></div>}
  </section>;
}

function HomeContent() {
  const { prefs, update, records, start } = useExample();
  const { activeAccountId, toast } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const [edit, setEdit] = useState(false);
  const [error, setError] = useState('');
  const [hidden, undo] = useState('');
  const c = prefs.constraints;
  const url = prefs.input.match(/https?:\/\/[^\s]+/i)?.[0];
  const lunch = activeAccountId === 'lunch';
  const short = c.minutes === 10;
  const full = params.get('view') === 'works';
  const ready = records.some(r => r.draft.status === 'ready');
  useEffect(() => { document.querySelector('main')?.scrollTo(0,0); }, [full]);
  const food = cooker.test(c.materials) || lunch && short;
  const pool = food ? short ? ['prep','late','fit','simple','scissors','access'] : ['emotion','knowledge','personal','count','prep','scissors','drawer','ride']
    : /通勤/.test(c.materials) ? [short ? 'platform' : 'ride','access','tidy','fit','late'] : [short ? 'access' : 'drawer','platform','tidy','late','fit'];
  const options = pool.filter(k=>!prefs.hidden.includes(k));
  const offset = prefs.shuffle % (options.length || 1);
  const rotated = [...options.slice(offset),...options.slice(0,offset)];
  const list = prefs.focus==='已收藏' ? prefs.favorites.filter(k=>picks[k] && !prefs.hidden.includes(k)) :
    rotated.sort((a,b)=>Number(genre[forms[b]||'test'][0]===prefs.focus)-Number(genre[forms[a]||'test'][0]===prefs.focus)).slice(0,3);
  function pick(k: string) {
    const item = stories[k];
    const src = signals.find(s=>s.id===picks[k].signal);
    start({ entry_kind:'blank', raw_input:item.title, source_refs:src ? [signalRef(src),...(src.comment?[commentRef(src)]:[])] : [],
      decision:{ direction:k, rationale:picks[k].why, original_question:item.title } }, { minutes:costs[k], method:'test' });
  }
  function submit() {
    if (!prefs.input.trim()) { setError('先写一句想法，或从今天的推荐开始。'); return; }
    if (url) {
      if (prefs.video.link !== url) update({ video: { link: url, topic: '', text: '', stage: 'link' }, parts: ['opening', 'turn'] });
      router.push('/discover?tab=imitate');
    } else start({ entry_kind: 'idea', raw_input: prefs.input.trim() });
  }
  if (full) return <div className="v-wrap"><Projects full/></div>;
  return <>
    <div className="v-wrap v-home">
      {ready && <Projects/>}
      <div className="section-line intro">
        <h1>今天想拍什么？</h1>
        <div className="shortcuts">
          <Link href="/discover"><Compass/>找热点</Link>
          <Link href="/discover?tab=imitate"><Link2/>拆解视频</Link>
          {lunch && <Link href="/?from=review" onClick={()=>update({review:"comment"})}><History/>从上期续拍</Link>}
        </div>
      </div>
      <form className="idea-bar" onSubmit={e=>{ e.preventDefault(); submit(); }}>
        <PenLine size={21}/>
        <textarea rows={1} value={prefs.input} id="idea" maxLength={600} aria-label="创作想法或视频链接"
          onKeyDown={e=>{if (e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }}}
          onChange={e=>{ setError(''); update({input:e.target.value}); }}
          placeholder="写下一句话，或粘贴一条参考视频链接…"/>
        <button type="button" className="quiet conditions" onClick={()=>setEdit(true)} aria-label="拍摄条件">
          <SlidersHorizontal size={16}/>{c.minutes} 分钟 · {c.framing==='hands'?'只拍手':'可露脸'}
        </button>
        <button className="ks-btn-primary">{url?'拆解视频':'生成选题'} <ArrowRight size={17}/></button>
      </form>
      {error && <p role="alert" className="v-warn">{error}</p>}
      {prefs.cold && <section className="v-hint my-4 space-y-3">
        <h2 className="font-semibold">你今天能拍到什么？</h2>
        <div className="flex flex-wrap gap-2">
          {['厨房和电饭锅', '收纳抽屉', '通勤路上'].map(s => <button className="v-choice" key={s}
            onClick={() => update({ cold: false, constraints: { ...c, materials: '手机、' + s } })}>{s}</button>)}
          <button className="v-action" onClick={() => update({ cold: false })}>跳过</button>
        </div>
      </section>}
      <div className="section-line daily">
        <h2>今日灵感</h2>
        <div>
          <label className="direction">{prefs.focus || '全部方向'} <ChevronDown size={16}/>
            <select value={prefs.focus} aria-label="调整推荐方向" onChange={e=>update({focus:e.target.value,shuffle:0})}>
              <option value="">全部方向</option>
              {[...Array.from(new Set(pool.map(k=>genre[forms[k]||'test'][0]))),'已收藏'].map(x=><option key={x}>{x}</option>)}
            </select>
          </label>
          {prefs.focus!=='已收藏' && <button className="quiet" disabled={options.length<2} onClick={()=>update({shuffle:prefs.shuffle+(options.length>3?3:1),focus:''})}><RefreshCw size={15}/>换一组</button>}
        </div>
      </div>
      {hidden && <p role="status" className="restore">已减少这条推荐 <button onClick={()=>{ update({hidden:prefs.hidden.filter(x=>x!==hidden)}); undo(''); }}>撤销</button></p>}
      <div className={'posters'+(prefs.focus==='已收藏'?' favorites':'')}>
        {list.map((k,i)=>{
          const data = picks[k], story=stories[k];
          const saved=prefs.favorites.includes(k);
          const primary=!i && prefs.focus!=='已收藏';
          const category=primary?'今日首选':genre[forms[k]||'test'][0];
          const type=genre[forms[k]||'test'][0];
          return <article key={k} className={primary?'pick':'alternate'}>
            <Photo tile={data.tile}/>
            <div className="poster-label">{primary && <><i/> 今日首选 <span>/</span></>}{type}</div>
            <div className="poster-info">
              <h3>{data.short || story.title}</h3>
              <p>{data.why}</p>
              <div className="v-row">
                <button aria-label={category+' · '+story.title} onClick={()=>pick(k)}>{primary?'看看怎么拍':costs[k]+' 分钟 · '+story.frames.length+' 镜'}<ArrowUpRight size={19}/></button>
                {primary && <span>{costs[k]} 分钟　/　{story.frames.length} 镜</span>}
              </div>
            </div>
            <div className="poster-tools">
              <button title={saved?'取消收藏':'收藏推荐'} aria-label={(saved?'取消收藏推荐':'收藏推荐')+story.title} aria-pressed={saved}
                onClick={()=>{update({favorites:saved?prefs.favorites.filter(x=>x!==k):[k,...prefs.favorites]});toast(saved?'已移出收藏':'已收藏，在今日灵感中选择「已收藏」查看');}}>
                <Bookmark size={18} fill={saved?'currentColor':'none'}/></button>
              <button title="不感兴趣" aria-label={'不感兴趣'+story.title} onClick={()=>{undo(k);update({hidden:[k,...prefs.hidden]});}}><MinusCircle size={18}/></button>
            </div>
          </article>;
        })}
      </div>
      {!list.length && <div className="empty-space"><h2>{prefs.focus==='已收藏'?'还没有收藏的推荐':'这组推荐已经看完了'}</h2>
        <button className="v-action" onClick={()=>update({focus:'',shuffle:0})}>返回今日灵感</button></div>}
      {!!prefs.hidden.length && <button className="quiet mt-2" onClick={()=>{update({hidden:[]});undo('');}}>恢复不感兴趣的推荐 · {prefs.hidden.length}</button>}
      {!ready && <Projects/>}
    </div>
    {edit && <Settings value={c} close={() => setEdit(false)} submit={constraints => { update({ constraints }); setEdit(false); }}/>}
    {params.get('from') === 'review' && lunch && <Review/>}
  </>;
}

export function ExampleHome() {
  return <Suspense fallback={<p role="status">正在读取示例…</p>}><HomeContent/></Suspense>;
}
