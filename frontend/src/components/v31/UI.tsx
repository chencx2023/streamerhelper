'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Check, Clapperboard, Scan, X, Pencil } from 'lucide-react';
import type { Shot } from '@/lib/v31/types';


export function Photo({ tile, className = '' }: { tile: number; className?: string }) {
  const sheet = tile < 9 ? 0 : tile < 33 ? 1 + Math.floor((tile - 9) / 6) : 5 + Math.floor((tile - 35) / 6);
  const single = tile === 33 || tile === 34;
  const source = single ? (tile === 33 ? 'tonight' : 'night') : ['storyboard','prep','kitchen','drawer','metro','feel','lesson','diary'][sheet];
  const [missing, setMissing] = useState('');
  useEffect(() => {
    if (!source || tile < 0) return;
    const img = new Image();
    img.onerror = () => setMissing(source);
    img.src = '/v31/' + source + '.png';
    return () => { img.onerror = null; };
  }, [source, tile]);
  if (!source || tile < 0 || source === missing) return <div className={'v-photo v-missing grid place-items-center ' + className}>
    <div className="text-center text-xs"><Scan className="mx-auto mb-2"/>自备素材</div>
  </div>;
  if (single) return <div aria-hidden="true" style={{backgroundImage:'url(/v31/' + source + '.png)'}} className={'v-photo feature-still ' + className}/>;
  const cell = sheet >= 5 ? (tile - 35) % 6 : sheet ? (tile - 9) % 6 : tile;
  const ratio = [1.5, 1, .6, .445, 1][sheet] ?? 2/3;
  const x = (cell % 3) * 50, y = Math.floor(cell / 3) * (sheet ? 100 : 50);
  return <div className={'v-photo sheet-' + sheet + ' ' + className} aria-hidden="true">
    <span style={{ backgroundImage: 'url(/v31/' + source + '.png)', backgroundPosition: x + '% ' + y + '%', width: 'max(101cqw,' + (101*ratio) + 'cqh)', height: 'max(101cqh,' + (101/ratio) + 'cqw)' }}/>
  </div>;
}

export function Frame({ shot, label, wide = false, edit }: { edit?: () => void; shot: Shot; label: string; wide?: boolean }) {
  return <figure className={'viewfinder' + (wide ? ' wide' : '')} aria-label={shot.action}>
    {shot.insert !== undefined && shot.tile >= 0 ?
      <div className="split-preview"><Photo tile={shot.tile}/><Photo tile={shot.insert}/></div> : <Photo tile={shot.tile}/>}
    <span className="vf-label">{label}</span>
    <span className="vf-ratio">{wide ? '16:9' : '9:16'}</span>
    {shot.tile < 0 && <span className="vf-placeholder">{shot.camera}</span>}
    <figcaption>{edit ? <button aria-label="编辑开场字幕" onClick={edit}>{shot.line} <Pencil size={14}/></button> : shot.line}</figcaption>
  </figure>;
}

export function Header({ title, back, actions }: { title: string; back?: string; actions?: ReactNode }) {

  const path = usePathname();
  useEffect(() => {
    if (path !== '/discover') document.querySelector('main')?.scrollTo(0, 0);
  }, [path]);
  return <div className="v-top">
    <div className="flex items-center gap-2 font-semibold">
      {back && <Link href={back} aria-label="返回" className="v-icon"><ArrowLeft size={18}/></Link>}
      {title}
    </div>
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      {actions}
    </div>
  </div>;
}

export function Dialog({ children, title, close, drawer = false, kind = '' }: {
  children: ReactNode; title: string; close: () => void; drawer?: boolean; kind?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close(); }}
    className={'v-dialog ' + (drawer ? 'v-drawer ' : '') + ' ' + kind}>
    <div className="flex flex-col max-h-[inherit]">
      <header className="v-row border-b px-5 py-4">
        <h2 className="flex gap-2 items-center font-semibold"><Clapperboard size={18} className="text-primary"/>{title}</h2>
        <button className="v-icon" aria-label="关闭" onClick={close}><X size={18}/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

export function Choices<T extends string | number>({ choices, value, choose }: {
  choices: readonly (readonly [T, string])[]; value: T; choose: (v: T) => void;
}) {
  return <div className="flex flex-wrap gap-2">{choices.map(([key, name]) =>
    <button key={key} type="button" className="v-choice" aria-pressed={value === key} onClick={() => choose(key)}>
      {key === value && <Check size={14}/>}{name}
    </button>)}</div>;
}
