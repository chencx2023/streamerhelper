'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useWorkspace } from '../WorkspaceContext';
import { localAdapter, prefix, resetExamples } from '@/lib/v31/local';
import { defaults, defaultKitchen, foodPattern } from '@/lib/v31/samples';
import { newDraft } from '@/lib/v31/planner';
import { EXAMPLE, type Constraints, type Seed, type TopicDraft } from '@/lib/v31/types';

interface Preferences {
  input: string;
  review?: 'comment' | 'views' | 'none' | 'personal';
  focus: string;
  shuffle: number;
  favorites: string[];
  hidden: string[];
  constraints: Constraints;
  saved: string[];
  skipped: string[];
  filter: string;
  platform: string;
  search: string;
  batch: number;
  cost: string;
  pinned: boolean;
  scroll: number;
  ideas: Record<string, { angle: string; need: string; quote: boolean; source?: boolean; choice?: string }>;
  video: { link: string; topic: string; text: string; stage: 'link' | 'manual' | 'success' | 'pasted' };
  cold: boolean;
  parts: string[];
  reviewComments: boolean;
  hypothesis: string;
  variable: string;
}
type Adapter = ReturnType<typeof localAdapter>;
interface ExampleState {
  prefs: Preferences;
  update: (patch: Partial<Preferences>) => void;
  adapter: Adapter;
  records: ReturnType<Adapter['list']>;
  current?: TopicDraft;
  start: (seed: Seed, overrides?: Partial<Constraints>) => void;
  perform: (action: () => void) => void;
  offer: (c: Constraints | null) => void;
  proposed: Constraints | null;
  reset: () => void;
}

const ExampleContext = createContext<ExampleState | null>(null);
export function useExample() {
  const ctx = useContext(ExampleContext);
  if (!ctx) throw new Error('请先打开示例模式');
  return ctx;
}

export function ExampleBoundary({ children }: { children: ReactNode }) {
  const { activeAccountId, loadingContext } = useWorkspace();
  if (!EXAMPLE) return children;
  if (loadingContext || !activeAccountId) return <div className="p-10 text-center" role="status">正在打开本地示例…</div>;
  return <ExampleProvider key={activeAccountId} account={activeAccountId}>{children}</ExampleProvider>;
}

function ExampleProvider({ children, account }: { children: ReactNode; account: string }) {
  const router = useRouter();
  const path = usePathname();
  const { toast } = useWorkspace();
  const [failure, setFailure] = useState('');
  const [proposal, setProposal] = useState<{ path: string; constraints: Constraints } | null>(null);
  const starting = useRef('');
  const prefsKey = prefix(account) + 'prefs';
  useEffect(() => {
    starting.current = '';
    setProposal(null);
  }, [path]);
  function load() {
    try {
      const adapter = localAdapter(account);
      const initial: Preferences = {
        input: '', shuffle: 0, focus: '', favorites: [], hidden: [], constraints: defaults(account), saved: [], skipped: [], filter: '为我推荐', search: '',
        scroll: 0, platform: '全部平台', ideas: {}, cold: account === 'new',
        video: { link: '', topic: '', text: '', stage: 'link' },
        batch: 0, cost: '所有时长', pinned: false,
        parts: ['opening', 'turn'], reviewComments: true, hypothesis: '', variable: '',
      };
      const prefs: Preferences = { ...initial, ...JSON.parse(localStorage.getItem(prefsKey) || '{}') };
      if (!Array.isArray(prefs.saved) || !Array.isArray(prefs.skipped) || !prefs.constraints || !prefs.video) return null;
      return { adapter, prefs, records: adapter.list() };
    } catch {
      return null;
    }
  }
  const [data, setData] = useState(load);
  const refresh = () => setData(load());
  function perform(action: () => void) {
    try {
      action();
      refresh();
    } catch (e) {
      setFailure(e instanceof Error && !(e instanceof DOMException) ? e.message : '无法写入浏览器存储，请检查空间和权限。');
    }
  }
  function reset() {
    if (window.confirm('清空两个示例账号的本地草稿、收藏和输入？正式项目不会受影响。')) {
      perform(() => { resetExamples(); window.location.assign('/'); });
    }
  }
  if (!data) return <div className="mx-auto max-w-lg my-20 ks-card p-8 space-y-4" role="alert">
    <h1 className="ks-section-title">暂时无法读取本地草稿</h1>
    <p>请检查浏览器存储权限或数据格式。重置会删除本机所有示例内容。</p>
    <button className="ks-btn-primary" onClick={refresh}>重试</button>
    <button className="ks-btn-ghost" onClick={reset}>重置示例</button>
  </div>;
  const { adapter, prefs, records } = data;
  const current = records.find(({ draft }) => path === '/topics/' + draft.id)?.draft;
  function update(patch: Partial<Preferences>) {
    try {
      const latest = JSON.parse(localStorage.getItem(prefsKey) || '{}');
      const next = { ...prefs, ...latest, ...patch };
      localStorage.setItem(prefsKey, JSON.stringify(next));
      setData({ adapter, records, prefs: next });
    } catch {
      setFailure('无法保存输入，请检查浏览器存储空间和权限。');
    }
  }
  function start(seed: Seed, overrides?: Partial<Constraints>) {
    if (starting.current === path) return;
    perform(() => {
      const constraints = { ...prefs.constraints, ...overrides };
      if (!seed.follow_up && !foodPattern.test(seed.raw_input) && seed.decision?.direction !== 'whole' && constraints.materials === defaultKitchen) constraints.materials = '手机';
      const draft = newDraft(account, seed, constraints);
      adapter.save(draft, 0);
      starting.current = path;
      router.push('/topics/' + draft.id);
    });
  }
  return <ExampleContext.Provider value={{
    prefs, update, records, current, start, adapter, perform, reset,
    offer: c => setProposal(c ? { path, constraints: c } : null),
    proposed: proposal?.path === path ? proposal.constraints : null,
  }}>
    {children}
    {failure && <div role="alert" className="fixed inset-x-4 bottom-4 z-[90] mx-auto max-w-lg ks-card p-4 text-sm">
      {failure} <button className="ks-btn-soft" onClick={() => { setFailure(''); refresh(); toast('已重新读取本地数据'); }}>重新载入</button>
    </div>}
  </ExampleContext.Provider>;
}
