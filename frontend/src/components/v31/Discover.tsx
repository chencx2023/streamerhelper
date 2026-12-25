'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpRight, Bookmark, ChevronDown, EyeOff, Link2, MessageCircle, Search, TrendingUp, X } from 'lucide-react';
import { signals, briefs, trend, type Signal } from '@/lib/v31/signals';
import { cooker } from '@/lib/v31/samples';
import { costs, stories } from '@/lib/v31/stories';
import { VideoImitationWorkbench } from '../v3/VideoImitationWorkbench';
import { useWorkspace } from '../WorkspaceContext';
import { useExample } from './ExampleContext';
import { Detail, Favorite } from './Detail';
import { Photo } from './UI';

const filters = ['为我推荐', '正在升温', '观众在问', '同行在拍', '跨圈灵感'];

function Insight({ s, filter, lunch }: { s: Signal; filter: string; lunch: boolean }) {
  const { prefs: { constraints: c, cost } } = useExample();
  const brief = briefs[s.id];
  const demand = s.comment ?? brief.search;
  const cross = filter === '跨圈灵感';
  const match = s.id === 'one-pot' && (!cooker.test(c.materials) || c.minutes < 45)
    ? '先从备菜开始，切完就数工具，不必等饭熟。' : s.fit;
  const quickKey = cost === '10 分钟内' && brief.options.find(k => costs[k] === 10);
  const quick = quickKey && stories[quickKey];
  const focus = filter === '观众在问' && demand;
  const hot = filter === '正在升温' && s.trend;
  return <>
    <div className="brief-visual">
      {s.tile<0 || focus || (filter==='为我推荐' && s.id==='prep') ? <blockquote>“{demand || s.title}”</blockquote> : <Photo tile={s.tile}/>}
      {hot && <div className="pulse" aria-hidden="true">{hot.map((n,i)=><i key={i} style={{height:(n/Math.max(...hot))*100+'%'}}/>)}</div>}
      <span>{s.platform}　{s.time}</span>
    </div>
    <div className="brief-info">
      <div className="brief-meta">{s.source} · {brief.field}{cross && ' → ' + (lunch ? '下班带饭' : '生活记录')}
        {hot && <span><TrendingUp size={15}/>{trend(s)}</span>}
      </div>
      <h2>{focus ? (s.comment?'评论追问':'示例搜索')+' · '+demand : s.title}</h2>
      {(!focus && s.id==='prep' && filter==='为我推荐') ? <p>{s.structure}</p> : focus ? <p>来自《{s.title}》</p> : <p className="brief-quote">
        {demand ? <><MessageCircle size={16}/>{s.comment ? '评论' : '搜索'}　“{demand}”</> : <>需求推断　{s.need}</>}</p>}
      <p className="takeaway"><b>{quick ? '10 分钟可拍' : cross ? '借个结构' : filter === '同行在拍' ? '换个切口' : '你能补拍'}</b>
        {quick ? quick.title + ' ' + quick.opening + '。' : cross ? brief.transfer : filter === '同行在拍' ? s.structure + brief.gap : match}</p>
      {quick && cross && <p className="brief-transfer">可迁移 · {brief.transfer}</p>}
    </div>
  </>;
}

function Gallery() {
  const { prefs, update } = useExample();
  const { activeAccountId } = useWorkspace();
  const lunch = activeAccountId === 'lunch';
  const { platform, search, constraints, cost } = prefs;
  const filter = prefs.filter === '适合我' ? filters[0] : prefs.filter;
  const [last, set] = useState('');
  const router = useRouter();
  const list = signals.filter(s => {
    const { field, options, search: term } = briefs[s.id];
    const same = field === (lunch ? '做饭' : '收纳');
    return prefs.skipped.includes(s.id) === (filter === '已跳过') &&
      (filter !== '正在升温' || s.trend) && (filter !== '观众在问' || s.comment || term) &&
      (filter !== '同行在拍' || same) && (filter !== '跨圈灵感' || !same) &&
      (filter !== '已收藏' || prefs.saved.includes(s.id)) &&
      (platform === '全部平台' || s.platform === platform) &&
      (cost === '所有时长' || options.some(k => costs[k] === 10)) &&
      [s.title, s.event, s.need, s.comment, s.source, field, term].join(' ').includes(search.trim());
  });
  if (filter === filters[0] && !cooker.test(constraints.materials)) list.sort((a,b) => Number(briefs[a.id].field === '做饭') - Number(briefs[b.id].field === '做饭'));
  if (filter === filters[0] && cost === '10 分钟内') list.sort((a,b) => costs[briefs[a.id].options[0]] - costs[briefs[b.id].options[0]]);
  if (filter === '正在升温') list.sort((a,b) => (b.trend![1] - b.trend![0]) - (a.trend![1] - a.trend![0]));
  if (filter === '跨圈灵感') list.sort((a,b) => Number(b.id === 'train') - Number(a.id === 'train'));
  function restore(id: string) {
    update({ skipped: prefs.skipped.filter(s => s !== id) });
    set('');
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => document.querySelector('main')?.scrollTo(0, prefs.scroll));
    return () => cancelAnimationFrame(frame);
  }, [prefs.scroll]);
  function select(name: string) {
    set('');
    update({ filter: name, scroll: 0, batch: 0 });
  }
  const limit = (prefs.batch + 1) * 8;
  return <>
    <div className="v-wrap v-gallery">
      <div className="v-row gallery-heading">
        <h1>灵感广场</h1>
        <div className="v-line">
          <Link className="quiet" href="/discover?tab=imitate"><Link2 size={16}/>拆解视频</Link>
          <button className="quiet" aria-pressed={filter === '已收藏'} onClick={() => select('已收藏')}><Bookmark size={16}/>已收藏</button>
          <button className="quiet" aria-pressed={filter === '已跳过'} onClick={() => select('已跳过')}><EyeOff size={16}/>已跳过</button>
        </div>
      </div>
      <div className="brief-search">
        <label><Search size={18}/>
          <input aria-label="搜索灵感" value={search} onChange={e => update({ search: e.target.value, scroll: 0, batch: 0 })} placeholder="搜话题、作者或观众原话"/>
        </label>
        <select aria-label="筛选平台" value={platform} onChange={e => update({ platform: e.target.value, scroll: 0, batch: 0 })}>
          {['全部平台', '抖音', '小红书', 'B站'].map(option => <option key={option}>{option}</option>)}
        </select>
        <select aria-label="拍摄时长" value={cost} onChange={e => update({ cost: e.target.value, scroll: 0, batch: 0 })}>
          <option>所有时长</option><option>10 分钟内</option>
        </select>
      </div>
      <nav aria-label="灵感筛选" className="v-filters">
        {filters.map(name => <button key={name} aria-pressed={filter === name} onClick={() => select(name)}>{name}</button>)}
      </nav>
      {filter==='已收藏' && prefs.favorites.length>0 && <Link className="v-action mt-4" href="/"
        onClick={()=>update({focus:'已收藏'})}>查看首页收藏的 {prefs.favorites.length} 个选题 <ArrowUpRight size={16}/></Link>}
      {last && <div className="v-row v-hint my-3" role="status">已跳过这条灵感 <button className="v-action" onClick={() => restore(last)}>撤销跳过</button></div>}
      {!list.length && <div className="text-center p-9 space-y-4">
        <h2>{filter === '已收藏' && !prefs.saved.length ? '还没有收藏的灵感' : '这里暂时没有匹配的灵感'}</h2>
        <button className="ks-btn-soft" onClick={() => update({ search: '', platform: '全部平台', cost: '所有时长', filter: prefs.skipped.length === signals.length ? '已跳过' : filters[0], scroll: 0, batch: 0 })}>
          {prefs.skipped.length === signals.length ? '查看已跳过' : '查看推荐灵感'}
        </button>
      </div>}
      <section className={'gallery-grid'+(filter==='观众在问'?' ask':'')}>
      {list.slice(0,limit).map(s => <article className="brief" key={s.id}>
        <button aria-label={s.title} className="brief-open" onClick={() => {
          update({ scroll: document.querySelector('main')?.scrollTop ?? 0 });
          router.push('/discover/signal/' + s.id, { scroll: false });
        }}>
          <Insight s={s} filter={filter} lunch={lunch}/>
          <span className="brief-next"><ArrowUpRight size={18}/></span>
        </button>
        <div className="brief-ops">
          <Favorite id={s.id}/>
          {filter === '已跳过' ? <button className="quiet" onClick={() => restore(s.id)}>恢复</button>
            : <button className="quiet" onClick={() => { update({ skipped: [s.id, ...prefs.skipped] }); set(s.id); }}><X size={16}/>跳过</button>}
        </div>
      </article>)}
      </section>
      {list.length > limit && <div className="text-center mt-5"><button className="ks-btn-secondary" onClick={() => update({ batch: prefs.batch + 1 })}>查看更多精选 <ChevronDown size={16}/></button></div>}
    </div>
  </>;
}

export function DetailPage({ kind, id }: { kind: string; id: string }) {
  const s = signals.find(item => kind === 'signal' && item.id === id);
  if (!s) return <div className="v-wrap py-16"><h1 className="ks-section-title mb-4">未找到这条示例线索</h1><Link className="ks-btn-primary" href="/discover">返回广场</Link></div>;
  return <><Gallery/><Detail signal={s}/></>;
}

export function ExampleDiscover() {
  const params = useSearchParams();
  return params.get('tab') === 'imitate' ? <VideoImitationWorkbench/> : <Gallery/>;
}
