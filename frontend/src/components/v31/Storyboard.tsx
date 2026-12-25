'use client';

import { useEffect, useRef, useState } from 'react';
import { SkipBack, SkipForward, Play, Pause, RotateCcw, Camera, CheckCircle2, Clapperboard } from 'lucide-react';
import type { Candidate, Shot } from '@/lib/v31/types';
import { duration, framesOf } from '@/lib/v31/planner';
import { Dialog, Frame, Photo } from './UI';

export const number = (i: number) => String(i).padStart(2, '0');
export function Summary({ plan }: { plan: Candidate }) {
  const frames = framesOf(plan);
  return <span className="film-length">可拍 {plan.constraints.minutes} 分钟 <i/> 成片约 {duration(frames)} 秒 <i/> 共 {frames.length} 镜</span>;
}

function time(shots: Shot[], i: number) {
  const begin = duration(shots.slice(0, i));
  return number(begin) + '–' + number(begin + shots[i].film_seconds) + ' 秒';
}

export function Storyboard({ plan, close, startOnSet=false, playFrom, approve }: {
  plan: Candidate; close: () => void; startOnSet?: boolean; playFrom?: number; approve?: () => void;
}) {
  const shots = framesOf(plan);
  const [onsite, setOrder] = useState(startOnSet && !!plan.storyboard);
  const [step, setStep] = useState(0);
  const [elapsed, setElapsed] = useState(() => duration(shots.slice(0,playFrom ?? 0)));
  const position = useRef(elapsed);
  function seek(value: number) {
    position.current = value;
    setElapsed(value);
  }
  const [playing, play] = useState(playFrom !== undefined);
  const total = duration(shots);
  const sorted = onsite ? [...shots].sort((a,b) => a.capture_order - b.capture_order) : shots;
  const index = onsite ? step : shots.findIndex((s,i)=> elapsed < duration(shots.slice(0,i+1)) || i===shots.length-1);
  const active = sorted[index];
  const end = elapsed >= total;
  const c = plan.constraints;
  useEffect(()=>{
    if (!playing || onsite) return;
    let start = performance.now();
    let request = 0;
    const tick = (now: number) => {
      const next = position.current + Math.max(0,now-start)/1000;
      if (next >= total) { seek(total); play(false); }
      else {
        if (now - start >= 40) { seek(next); start = now; }
        request = requestAnimationFrame(tick);
      }
    };
    request = requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(request);
  }, [playing, onsite, total]);

  useEffect(() => {
    const pause = () => { if (document.hidden) play(false); };
    document.addEventListener('visibilitychange', pause);
    return () => document.removeEventListener('visibilitychange', pause);
  }, []);
  function jump(i: number) {
    if (onsite) setStep(i);
    else seek(duration(shots.slice(0,i)));
  }
  function switchOrder(next: boolean) {
    play(false);
    setOrder(next);
    setStep(0);
    seek(0);
  }
  function toggle() {
    if (end) seek(0);
    play(!playing);
  }
  const backup = c.support===false
    ? '单手拍不稳时，把手机靠在稳固的物体上，留出手部动作的位置。'
    : active.tile < 0 ? '没有现场素材时，拍自己的手写记录，并在字幕中标明来源。'
      : active.camera.includes('俯') ? '无法俯拍时，改在台面斜侧拍，保证手不挡住主体。'
        : '环境杂乱就收紧景别，只留下' + active.name + '的关键动作。';
  return <Dialog title="分镜预览" kind={'board-modal'+(onsite?' on-location':'')} close={close}>
    <div className="board-body" onKeyDown={e=>{
      if (e.target instanceof HTMLInputElement) return;
      if (e.key==='ArrowRight') jump(Math.min(sorted.length-1,index+1));
      if (e.key==='ArrowLeft') jump(Math.max(0,index-1));
    }}>
      <div className="board-head">
        <div className="switch">
          <button aria-pressed={!onsite} onClick={()=>switchOrder(false)}><Clapperboard size={16}/>成片顺序</button>
          <button disabled={!plan.storyboard} aria-pressed={onsite} onClick={()=>switchOrder(true)}><Camera size={16}/>现场拍摄顺序</button>
        </div>
        <span>{onsite ? '现场清单　/　共 '+shots.length+' 步' : '静帧预演　/　约 '+total+' 秒'}</span>
      </div>
      <div className="board-preview">
        <Frame key={active.id} shot={active} label={(onsite?'现场 ':'成片 ')+number(index+1)} wide={c.platform==='bilibili'}/>
        <div className="transport">
          <button className="v-icon" aria-label="上一镜" disabled={!index} onClick={()=>jump(index-1)}><SkipBack size={17}/></button>
          {onsite ? <span>{index+1} / {sorted.length}</span> :
            <button className="play-btn" aria-label={playing?'暂停':end?'重新播放':'播放静帧'} onClick={toggle}>
              {playing ? <Pause/> : end ? <RotateCcw/> : <Play/>}
            </button>}
          <button className="v-icon" aria-label="下一镜" disabled={index===sorted.length-1} onClick={()=>jump(index+1)}><SkipForward size={17}/></button>
        </div>
      </div>
      <div className="board-info" aria-live="polite">
        <span className="eyebrow">{onsite ? '现场第 '+active.capture_order+' 镜' : '成片 '+time(shots,index)}</span>
        <h3>{active.name}</h3>
        <p>{active.action}</p>
        <dl>
          {onsite && <><dt>机位</dt><dd>{active.camera}</dd><dt>准备</dt><dd>{plan.content.materials}</dd></>}
          <dt>{c.voice?'口播':'字幕'}</dt><dd>{active.line}</dd>
          <dt>{plan.result_prompt?'取证':'重点'}</dt><dd>{active.evidence}</dd>
          {!onsite && <><dt>节奏</dt><dd>{active.film_seconds} 秒 · {index===0?'建立开场':index===sorted.length-1?'停留后收尾':'接上「'+sorted[index-1].name+'」'}</dd></>}
        </dl>
        {onsite && <><p className="done"><CheckCircle2 size={18}/>{active.done}</p><div className="backup">备选 · {backup}</div></>}
      </div>
      <div className="board-reel">
        {!onsite && <div className="scrubber">
          <span>00:{number(Math.floor(elapsed))}</span>
          <input type="range" aria-label="预演进度" min={0} max={total} step={0.01} value={elapsed} onChange={e=>seek(+e.target.value)}
            style={{background:'linear-gradient(90deg,var(--signal) '+elapsed/total*100+'%,#74747b66 0)'}}/>
          <span>00:{number(total)}</span>
        </div>}
        <ol data-testid="shots">{sorted.map((shot,i)=><li key={shot.id} style={{flexGrow:onsite?1:shot.film_seconds}}>
          <button onClick={()=>jump(i)} data-shot={shot.id} aria-pressed={i===index} aria-label={'第 '+(i+1)+' 镜 '+shot.name}>
            <Photo tile={shot.tile}/><b>{number(i+1)}</b>
            <span>{shot.name}</span>{!onsite && <small>{shot.film_seconds}s</small>}
          </button>
        </li>)}</ol>
        {plan.result_prompt && <p className="result">拍完再填 · {plan.result_prompt}</p>}
        <p className="v-note">发布后看什么 · {plan.content.observe}</p>
      </div>
    </div>
    <footer className="v-actions">
      <span className="v-note mr-auto">{startOnSet?'待拍 · 已保存至本机':'静帧示意 · 未创建画布'}</span>
      <button className="ks-btn-ghost" onClick={close}>返回选题</button>
      {approve && <button className="ks-btn-primary" onClick={approve}>就拍这条</button>}
    </footer>
  </Dialog>;
}
