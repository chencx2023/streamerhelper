'use client';

import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { useExample } from './ExampleContext';
import { Choices, Dialog, Photo } from './UI';
import { question } from '@/lib/v31/samples';
import type { Source } from '@/lib/v31/types';

export const publications = {
  comment: { title: '下班带饭，第一锅焖饭', id: 'pub-061', tile: 5, fact: '1,286 次播放', version: 'v3',
    cut: '先拍原料，接着用菜刀切配，最后开盖展示成品。没有记录清洗件数。' },
  views: { title: '今晚只想做一锅饭', id: 'pub-052', tile: 0, fact: '824 次播放', version: 'v1',
    cut: '前三秒先介绍食材，切到合盖，最后展示焖饭成品。没有留存数据。' },
  none: { title: '第一次打包午餐', id: 'pub-049', tile: 42, fact: '暂无有效反馈', version: 'v2',
    cut: '照片只拍到打包好的便当，没有交代用什么装。' },
  personal: { title: '我的第一份便当', id: 'pub-041', tile: 47, fact: '创作者手记', version: 'v1',
    cut: '用花模做便当，记下第一次开始带饭的心情。' },
};
export type ReviewKey = keyof typeof publications;

export function Review() {
  const { start, prefs, update } = useExample();
  const router = useRouter();
  const key = prefs.review ?? (prefs.reviewComments ? 'comment' : 'views');
  const { title, id, fact, version, tile, cut } = publications[key];
  const comments = key === 'comment';
  const custom = key === 'views' && !!(prefs.hypothesis.trim() || prefs.variable.trim());
  const snapshot = title + ' · ' + version + ' · ' + fact;
  const proposal = {
    comment: { idea: question, keep: '菜谱和份量', change: '切菜工具', direction: 'scissors', basis:'comment', focus:'content' },
    views: { idea: '同一道焖饭，把开盖提前到第一秒，观众会多停一会儿吗？', keep:'焖饭主题和菜谱', change:'前三秒开场', direction:'coldOpen', basis:'hypothesis', focus:'retention' },
    none: { idea:'选饭盒，先带上你的通勤包。', keep:'带饭场景', change:'补上选盒细节', direction:'fit', basis:'none', focus:'continuation' },
    personal: { idea:'带饭一个月后，我放弃了精致便当。', keep:'自己的便当日记', change:'讲讲一个月后的选择', direction:'personal', basis:'personal', focus:'continuation' },
  } as const;
  const item = proposal[key];
  const variable = custom ? prefs.variable.trim() : item.change;
  const hypothesis = custom ? prefs.hypothesis.trim() : item.idea;
  function next() {
    const refs: Source[] = [{ kind:'publish', record_id:id, url:null, locator:'抖音 · 实发版 ' + version, snapshot: snapshot + '。' + cut }];
    if (comments) refs.push({ kind:'comment', record_id:id+'-c1', url:null, locator:id+' · 评论 1', snapshot: question });
    start({ entry_kind:'follow_up', raw_input:hypothesis, source_refs:refs,
      decision: { direction:custom ? 'own' : item.direction, rationale:hypothesis, original_question:hypothesis },
      follow_up:{ past_publish_id:id, keep:custom ? '菜谱和份量' : item.keep, change:variable, basis:item.basis, focus:custom ? 'content' : item.focus },
    }, { minutes: key === 'none' || comments ? 10 : 45, method:'test' });
  }
  return <Dialog title="上期作品与复盘" close={() => router.replace('/')}>
    <div className="v-body space-y-4">
      <Choices choices={[[ 'comment','有观众追问'],['views','仅有播放量'],['none','没有反馈'],['personal','我想接着拍']]}
        value={key} choose={review => update({ review })}/>
      <Photo tile={tile} className="h-40 rounded-xl"/>
      <p className="font-semibold">{snapshot}</p>
      <details className="v-muted"><summary>查看上期实发版本 · {id}</summary>抖音 · 示例作品 · {cut}</details>
      <section className="v-hint space-y-2">
        <b>{{ comment:'事实 · 示例评论原话', views:'自己的新假设', none:'没有反馈依据', personal:'我的续拍计划' }[key]}</b>
        <p className="font-semibold text-base">{comments ? '“'+question+'”' : hypothesis}</p>
        <p>{{ comment:'推断 · 这位观众可能更关心饭后收拾的麻烦。', views:'事实 · 只有播放量，缺少评论与留存，无法判断观众偏好。', none:'沿着上一期留白的细节，示范怎么试尺寸。没有观众反馈，不推测偏好。', personal:'用同一个饭盒串起两次选择，保留自己的观点。' }[key]}</p>
      </section>
      {key === 'views' && <div className="space-y-2">
        <label className="v-stack">或自己设计内容实验
          <input className="ks-input" aria-label="自己的新假设" maxLength={80} placeholder="写下自己的问题" value={prefs.hypothesis} onChange={e => update({hypothesis:e.target.value})}/>
        </label>
        <label className="v-stack">这次只改<input className="ks-input" placeholder="例如，分装时间" maxLength={30} value={prefs.variable} onChange={e => update({variable:e.target.value})}/></label>
      </div>}
      {(key === 'views' || comments) && <p>{comments || custom ? '作品内容实验' : '账号经营实验'} · 保留{custom ? '菜谱和份量' : item.keep}，只改{variable || '一个条件'}。{comments ? '数一数两次分别要洗几件。' : custom ? '记录前后差别。' : '发布后再看前三秒留存，有可比数据才能判断。'}</p>}
    </div>
    <div className="v-actions"><button className="ks-btn-primary" disabled={!hypothesis || !variable} onClick={next}>用这个方向续拍 <ArrowRight size={16}/></button></div>
  </Dialog>;
}
