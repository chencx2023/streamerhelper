'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import {
  ArrowRight, Bookmark, Camera, ChevronDown, ChevronRight, Clock3, Layers3, Compass, House,
  Moon, Pin, Undo2, PanelRightClose, RotateCcw, Sun, Video, WandSparkles, AudioLines, Lightbulb,
} from 'lucide-react';
import { useWorkspace } from '../WorkspaceContext';
import { useCopilot } from '../CopilotContext';
import { sampleIdea } from '@/lib/v31/samples';
import { framing, methods, selected, conflict } from '@/lib/v31/planner';
import { formats } from '@/lib/v31/scripts';
import { platformCodeToCn } from '@/lib/v3Types';
import { useExample } from './ExampleContext';
import { Photo } from './UI';

function Links() {
  const path = usePathname();
  const works = useSearchParams().get('view') === 'works' || path.startsWith('/topics/');
  const { update, prefs } = useExample();
  const { closeCopilot } = useCopilot();
  return <nav className="studio-nav" aria-label="创作导航" onClick={() => { if (!prefs.pinned) closeCopilot(); }}>
    <Link aria-current={path === '/' && !works ? 'page' : undefined} href="/"><House/>创作首页</Link>
    <Link aria-current={path.startsWith('/discover') && prefs.filter !== '已收藏' ? 'page' : undefined} href="/discover"
      onClick={() => { if (prefs.filter === '已收藏') update({filter:'为我推荐', scroll:0}); }}><Compass/>灵感广场</Link>
    <Link aria-current={works ? 'page' : undefined} href="/?view=works"><Layers3/>我的作品</Link>
    <Link aria-current={path === '/discover' && prefs.filter === '已收藏' ? 'page' : undefined} href="/discover"
      onClick={() => update({ filter:'已收藏', search:'', platform:'全部平台', cost:'所有时长', batch:0, scroll:0 })}><Bookmark/>我的收藏</Link>
  </nav>;
}

export function ExampleNavigation({ dark, toggleTheme }: { dark: boolean; toggleTheme: () => void }) {
  const { activeAccountId, setActiveAccountId, accounts } = useWorkspace();
  const { reset } = useExample();
  const { isOpen, openCopilot, closeCopilot } = useCopilot();
  const router = useRouter();
  const path = usePathname();
  const name = accounts.find(a => a.id === activeAccountId)?.name;
  useEffect(() => {
    if (path !== '/discover') document.querySelector('main')?.scrollTo(0,0);
  }, [path]);
  return <header className="mast">
    <Link href="/" className="wordmark"><svg viewBox="0 0 40 40" width="34" height="34" fill="currentColor"><path d="M3 14C3 7 7 3 14 3h22L25 14H14l-11 11zM37 26c0 7-4 11-11 11H4l11-11h11l11-11z"/><path d="m16 15 9 5-9 5z"/></svg><b>StreamerHelper</b></Link>
    <Suspense><Links/></Suspense>
    <div className="utilities">
      <button className="helper" aria-label="创作助手" aria-expanded={isOpen} onClick={isOpen ? closeCopilot : openCopilot}>
        <AudioLines size={19}/> <span>创作助手</span>
      </button>
      <button className="v-icon" onClick={toggleTheme} aria-label={dark ? '切换浅色主题' : '切换深色主题'}>
        {dark ? <Sun size={19}/> : <Moon size={19}/>}
      </button>
      <button className="reset-mode" aria-label="重置示例" title="重置示例" onClick={reset}><RotateCcw size={14}/>示例</button>
      <label className="profile">
        <span className="profile-img"><Photo tile={activeAccountId === 'lunch' ? 45 : 7}/></span><span>{name}</span><ChevronDown size={15}/>
        <select className="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="切换示例账号" value={activeAccountId}
          onChange={e => { closeCopilot(); setActiveAccountId(e.target.value); router.replace('/'); }}>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
    </div>
  </header>;
}

export function ExampleAssistant() {
  const { isOpen, closeCopilot, openCopilot } = useCopilot();
  const { activeAccountId } = useWorkspace();
  const { current, prefs, update, offer, adapter, records, perform } = useExample();
  const path = usePathname();
  const c = current?.constraints ?? prefs.constraints;
  const home = path === '/' && typeof window !== 'undefined' && !window.location.search.includes('view=works');
  const [previous, remember] = useState<string | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (prefs.pinned && window.innerWidth >= 1180) openCopilot();
  }, [prefs.pinned, openCopilot]);
  useEffect(() => {
    if (!isOpen || prefs.pinned) return;
    const opener = document.activeElement;
    close.current?.focus();
    return () => { if (opener instanceof HTMLElement) opener.focus({ preventScroll: true }); };
  }, [isOpen, prefs.pinned]);
  if (!isOpen) return null;
  function hide() {
    if (prefs.pinned) update({ pinned: false });
    closeCopilot();
  }
  function dismiss() { if (!prefs.pinned || window.innerWidth < 1180) closeCopilot(); }
  const kind = current && selected(current)?.storytelling?.kind || 'test';
  const choices = kind === 'test' ? methods : formats(kind);
  const method = c.method !== 'test' ? 'test' : kind === 'test' ? 'compare' : 'sequence';
  const option = { ...c, method } as typeof c;
  const warning = current && conflict(current);
  const alternative = current && adapter.preview(current, option);
  return <aside aria-label="创作助手" className={'v-assistant' + (prefs.pinned ? ' pinned' : '')} onKeyDown={e => { if (e.key === 'Escape') hide(); }}>
    <div className="v-row h-16 shrink-0 border-b px-5">
      <h2 className="flex items-center gap-2 font-semibold"><AudioLines size={18} className="text-primary"/>创作助手</h2>
      <button className="v-icon pin ml-auto" aria-label="固定助手" aria-pressed={prefs.pinned} onClick={() => update({ pinned: !prefs.pinned })}><Pin size={17}/></button>
      <button ref={close} onClick={hide} className="v-icon" aria-label="收起助手"><PanelRightClose size={17}/></button>
    </div>
    <div className="p-5 flex-1 space-y-7 overflow-y-auto">
      <div className="space-y-3">
        <div className="v-note">{current ? '这次的拍摄条件' : '今天的拍摄条件'}</div>
        <p className="v-line"><Clock3/>{c.minutes} 分钟 <span className="text-muted-foreground">·</span> {framing[c.framing]}</p>
        <p className="v-line"><Camera/>{c.materials || '还没选好材料'}</p>
        <p className="v-line"><Video/>{platformCodeToCn(c.platform)} · {current ? selected(current)?.storytelling?.style || methods[c.method] : c.voice ? '口播' : '画面字幕'}</p>
      </div>
      <section className="v-hint space-y-3">
        <h3 className="v-line font-semibold"><Lightbulb/>{current ? '换个拍法试试' : home ? '给你一个起点' : '怎么挑一条灵感？'}</h3>
        {current ? <>
          {warning && <p className="v-warn">{warning}</p>}
          <Photo tile={alternative?.storyboard?.[0].tile ?? -1} className="aspect-[2/1] rounded-lg"/>
          <p><b>{alternative?.content.promise}</b></p>
          <p>把第一镜换成「{alternative?.storyboard?.[0].name}」</p>
          <p>“{alternative?.content.opening_line}”</p>
          <button className="v-action" onClick={() => {
            offer(option); dismiss();
          }}>预览{method === 'compare' ? methods.compare : choices[method]} <ArrowRight size={14}/></button>
          <button className="v-action" onClick={() => {
            offer({ ...c, minutes: c.minutes === 10 ? 45 : 10 }); dismiss();
          }}>预览 {c.minutes === 10 ? '45' : '10'} 分钟方案 <ArrowRight size={14}/></button>
          {c.support !== false && <button className="v-action" onClick={() => {
            offer({ ...c, support: false }); dismiss();
          }}>没有支架？预览备用机位 <Camera size={15}/></button>}
          {records.find(r => r.draft.id === current.id)?.canUndo &&
            <button className="v-action" onClick={() => perform(() => adapter.undo(current.id, current.version))}><Undo2 size={15}/>撤销上次修改</button>}
        </> : home ? <>
          <p>{activeAccountId === 'lunch' ? c.minutes === 10 ? '只有十分钟？从一块空案板拍起，看看切完菜就要洗几件工具。' : '试试把镜头从成品转向水槽，拍出一顿饭真正要收拾多少东西。' : '从随手就能拍到的东西开始。比如，出门前找钥匙要翻几个口袋？'}</p>
          <button className="v-action" onClick={() => {
            remember(prefs.input);
            update({ input: activeAccountId === 'lunch' ? sampleIdea : '想拍通勤包收纳' }); dismiss();
            requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#idea')?.focus());
          }}>填入示例想法 <ArrowRight size={14}/></button>
          {previous !== null && <button className="v-action" onClick={() => { update({ input: previous }); remember(null); }}>撤销填入</button>}
        </> : <>
          <p>先看观众问了什么，再挑一个能用手机拍清楚的细节。</p>
          <Link href="/discover" className="v-action" onClick={() => {update({ filter: '观众在问', batch: 0, scroll: 0 }); dismiss();}}>只看观众问题 <ArrowRight size={14}/></Link>
        </>}
      </section>
      {current ? <section className="space-y-3">
        <h3 className="v-line font-semibold"><WandSparkles/>发完看什么</h3>
        <p className="v-muted">{current.content.observe}</p>
      </section> : home && activeAccountId === 'lunch' ? <section className="space-y-3">
        <h3 className="font-semibold">接着上期拍</h3>
        <Link onClick={()=>{ update({ review:'comment' }); dismiss(); }} href="/?from=review" className="block space-y-2 group">
          <Photo tile={5} className="aspect-[2/1] rounded-xl"/>
          <div className="v-row font-medium group-hover:text-primary">下班带饭，第一锅焖饭<ChevronRight size={15}/></div>
          <p className="v-note">查看上期作品与复盘</p>
        </Link>
      </section> : null}
    </div>
    <div className="v-note p-5 border-t">本地建议 · 未连接模型</div>
  </aside>;
}
