import { PROJECT, labels, type Candidate, type Constraints, type Content, type Field, type Meta, type Seed, type TopicDraft, type Shot } from './types';
import { cooker, outsidePrep, question, subjectFor, utensilChange } from './samples';
import { comparisons, longer, shortened, shot, stories, type Story } from './stories';

import { formats, forms, narrative } from './scripts';

export const fields = Object.keys(labels) as Field[];
export const methods = { test: '悬念实测', sequence: '顺序记录', compare: '同条件对比', explain: '生活化分享' };
export const framing = { hands: '只拍手', face: '可以露脸' };

function baseKey(seed: Seed) {
  if (seed.decision) return seed.decision.direction;
  if (seed.follow_up) return seed.raw_input === question && seed.follow_up.change === utensilChange ? 'scissors' : 'own';
  return subjectFor(seed.raw_input);
}

export function activeKey(seed: Seed, minutes: number) {
  const base = baseKey(seed);
  if (minutes === 10) return shortened[base] ?? base;
  if (seed.entry_kind === 'idea' || seed.entry_kind === 'reference') return base;
  return longer[base] ?? base;
}

// New or unrecognised subjects stay attached to the author's words, without invented footage.
function original(seed: Seed, short: boolean): Story {
  const topic = seed.decision?.topic || seed.raw_input;
  const change = seed.follow_up?.change;
  const focus = seed.angle || topic;
  const subject = focus.length > 24 ? (focus.match(/^.{5,23}?[。！？]/)?.[0] || focus.slice(0,22)+'…') : focus;
  const title = focus;
  const test = change ? '保持' + seed.follow_up?.keep + '相同，只改' + change : '';
  if (!change) {
    const frames = [
      shot(-1,1,3,'进入现场','固定近景，避开无关人物','找一件能让人认出这个场景的物品，先拍它。',subject,'你自己的现场','能看清主体'),
      shot(-1,2,5,'留下细节','从远到近','把最想讲的瞬间完整拍下来。','让我记住的是这个细节。','一个具体动作','动作从开始到结束都在画面里'),
      shot(-1,3,4,'我的感受','停在动作后的场景','留两秒空镜，写下自己的感受。','这一刻，我想说……','自己的感受','字幕有停留时间'),
    ];
    return {
      audience: '有相似经历的人', scene: topic, angle: seed.angle || '从一个细节讲起', scope: short ? '一个片段' : '个人记录',
      title, opening: '从自己的画面开始', need: '想看到一个有具体细节的瞬间',
      proof: short ? '只留第一步和一个动作，其余想法留在原文。' : '先定下场景，再挑一个动作和一句自己的感受。按你的经历改写示例字幕。',
      materials: '自己的物品或已有片段', result: '', observe: '哪些细节让别人想起了自己的经历？', frames: short ? frames.slice(0,2) : frames,
    };
  }
  const frames = [
    shot(-1, 1, 3, '交代起点', '正上方固定，主体居中', '近拍与「' + subject + '」有关的实物或记录。', subject, '真实起始状态', '物品和第一个动作同框'),
    shot(-1, 2, 5, '实际操作', '侧面近景，手从右侧入画', (test || '从第一步开始') + '，连续记录动作和时间。', change ? '只改' + change + '。' : '这里是我遇到的难点。', test || '保留完整步骤', '原片可以还原这次操作'),
    shot(-1, 3, 5, '核对记录', '贴近操作结果，留出字幕区', '对照原片复核' + (change || '这个步骤') + '，把没验证的留到下次。', '本次观察到 __。', '自己的实际记录', '结论能在原片中找到')];
  if (!short) frames.splice(2, 0, shot(-1, 3, 5, '回看关键细节', '手部特写', '单独补拍最费事的环节。', '再看一遍细节。', '动作前后变化', '关键动作无遮挡'));
  return {
    audience: '也在尝试这件事的人', scene: topic, angle: seed.angle ?? change ?? '亲手验证', scope: short ? '只拍第一步' : '一次完整操作',
    title, opening: '从手边的材料出发', need: '想知道实际操作哪里容易卡住',
    proof: test ? test + '。保留两次记录，在相同条件下复核。' : short ? '只记录第一步，拍下操作前后和用时。' : '连续记录每一步，用同一标准核对变化和用时。',
    materials: '自己的实物、原始记录', result: '实际观察 __', observe: '观众追问了哪个具体步骤',
    frames: frames.map((s, i) => ({ ...s, id: 's' + (i + 1), capture_order: i + 1 })),
  };
}

function paired(base: Story): Story {
  const common = '同一任务、同一机位，只改变一个条件。';
  const first = base.frames.find(s => s.capture_order === 1)!;
  return {
    ...base, title: base.title.replace(/[？?]$/, '') + '，换个顺序呢？',
    proof: common + '分别计时，记录两次的起止点，不从一次结果推断普遍效果。',
    materials: base.materials + '、两份同条件记录', result: '原顺序 __ 秒，新顺序 __ 秒',
    frames: [
      shot(-1, 3, 3, '两个起点', '左右分屏', '并排放好两次操作的起始画面。', '换个顺序，时间会变吗？', common, '能看到对照条件'),
      { ...first, film_seconds: 5, line: '先按原来的顺序做。' },
      shot(first.tile, 2, 6, '只换顺序', first.camera, '同样的取景和份量，按新顺序重做并计时。', '这次只换顺序。', '两次计时口径一致', '两份原片可对照'),
      shot(-1, 4, 5, '对照两次记录', '正对记录', '拍全两份时间记录。', '第一次 __ 秒，第二次 __ 秒。', '起止时间', '两次记录都在画面中'),
    ],
  };
}

function expression(base: Story, key: string, method: Constraints['method']) {
  if (method === 'compare') {
    const other = comparisons[key];
    if (other && other !== base) return other;
    if (other === base) return { ...base, materials: base.materials + '、两组对照卡',
      frames: [shot(-1, base.frames.length + 1, 3, '对照卡', '双画面同框', '并排放两组记录卡，标出唯一变量。', '只换一处，结果差多少？', '两组起点', '唯一变量可读'), ...base.frames] };
    return paired(base);
  }
  if (method === 'sequence') {
    const frames = [...base.frames].sort((a,b) => a.capture_order - b.capture_order);
    const first = { ...frames[0], line: '从第一步算，' + base.frames[0].line, action: '保留开始时刻。' + frames[0].action };
    return { ...base, materials: base.materials + '、分段时间记录', proof: '按时间顺拍，不跳过中间步骤。' + base.proof,
      frames: [first, ...frames.slice(1).map(s => ({ ...s, line: s === base.frames[0] ? s.name + '，到这里先别跳过。' : s.line }))] };
  }
  if (method === 'explain') {
    const note = shot(-1, 1, 3, '我的困扰', '手写便签居中', '写下自己的困扰，把便签放到镜头中央。', '我最怕的，就是这一步。', '亲历的问题', '字迹清晰');
    return { ...base, proof: '只讲自己的这一次。' + base.proof, materials: base.materials + '、手写便签和原声',
      frames: [note, ...base.frames.map(s => ({ ...s, capture_order: s.capture_order + 1 }))] };
  }
  return base;
}

// Keep the topic fixed. Changing the hook is an account experiment, not a claim about cookware.
const retention: Story = {
  ...stories.count, title: '今晚只想做一锅饭', angle: '成品先出场', scope: '同题换开头', result: '',
  proof: '同一份焖饭，先放开盖的三秒，再回到备菜。发布后才有留存可比，播放数不能解释原因。',
  materials: '电饭锅、食材、上期镜头清单', observe: '若有可比的前三秒留存，按相同口径记录两期开场差异。没有数据就留空。',
  frames: [
    shot(15,3,3,'先开盖','固定侧拍','先放刚开锅的热气。','下班回家，就想吃这一口。','新开场','开盖完整'),
    { ...stories.count.frames[1], line: '还是上次的食材。' },
    shot(4,2,5,'合盖','锅边近景','食材下锅，合上锅盖。','交给电饭锅。','保持菜谱不变','食材和合盖同框'),
    shot(33,4,4,'盛饭','侧拍','盛出一碗饭。','明天的午饭也有了。','保留相同主题','饭碗和锅都能看清'),
  ],
};
const quickOpen: Story = {
  ...retention, title:'同一锅焖饭，开头先让观众听见什么？', scope:'只补拍开场',
  proof:'保留上期正文。只补拍准备食材的声音，作为另一版开场。留待发布后再看前三秒留存。',
  materials:'一块案板、食材、上期自己的素材',
  frames:[
    shot(19,2,3,'切菜声先入','案板斜侧固定','把第一刀的声音剪在画面出现前。','听，是今晚的焖饭。','只替换前三秒','切菜声清楚'),
    shot(18,1,4,'原作衔接','沿用上期机位','先用原作确认构图，标好正文衔接点。','今晚只想做一锅饭。','原作正文不变','前后两个画面能衔接'),
  ],
};

function borrowed(key: string, title: string, frames: Shot[]) {
  const lines: Record<string, [string,string]> = {
    count: ['我以为一口锅就够了。','可切菜用过的刀和板呢？'],
    prep: ['备个菜，一块板总够吧？','菜越切越多，得拿碗来装了。'],
    ride: ['我以为早高峰都花在等车上。','这条换乘通道，得单独算。'],
    drawer: ['都分好类，就一定顺手了？','偏偏最常用的削皮刀藏在下面。'],
    emotion: ['九点了，本来打算倒头就睡。','可手还是伸向了那颗番茄。'],
    knowledge: ['我以为，选饭盒只要看容量。','带去公司，才想起加热这件事。'],
    personal: ['以为每天都会喜欢做兔子饭团。','直到我回头看了一眼桌子。'],
  };
  const middle = frames[Math.floor(frames.length/2)];
  return lines[key] ?? ['说起「' + title.slice(0,22) + '」，我原先想得很简单。', '直到这里。' + middle.line];
}

export function preview(seed: Seed, c: Constraints, version: number): Candidate {
  const key = activeKey(seed, c.minutes);
  const short = c.minutes === 10;
  const kind = seed.follow_up?.focus==='content' ? 'test' : forms[key] ?? 'test';
  const source = key === 'coldOpen' ? retention : key === 'quickOpen' ? quickOpen : stories[key] ?? original(seed, short);
  const story = kind === 'test' ? expression(source, key, c.method) : narrative(source, c.method, kind);
  const style = kind === 'test' ? methods[c.method] : formats(kind)[c.method === 'compare' ? 'test' : c.method];
  const frames = story.frames.map((s, i) => ({ ...s, id: 'frame-' + i, film_seconds: i === 0 ? 3 : s.film_seconds }));
  const first = frames[0];
  const onsite = frames.find(s => s.capture_order === 1)!;
  const lines = borrowed(key, story.title, frames);
  if (seed.source_refs?.some(r => r.structure === 'opening')) {
    first.line = lines[0];
    first.action = (kind==='test' ? '先闪过证据特写。' : '先给一个细节，字幕说出原来的期待。') + first.action;
  }
  if (seed.source_refs?.some(r => r.structure === 'turn')) {
    const pivot = frames[Math.floor(frames.length / 2)];
    pivot.action = '转折处停一拍。' + pivot.action;
    pivot.line = lines[1];
  }
  if (c.framing === 'face') {
    first.action = '正面出镜提问，切到现场。' + first.action;
    first.tile = -1;
    first.camera = '手机平视，人物居中，再切手部';
  }
  if (c.support === false) {
    frames.forEach(f => { f.camera = /站台|闸机|通道/.test(f.camera) ? '停稳后单手取景，避开其他行人' :
        /俯拍|上方/.test(f.camera) ? '单手从斜上方拍，另一只手入画' : '手机靠稳在台边，侧面近景'; });
  }
  const format = [c.platform === 'bilibili' ? '横屏' : '竖屏', framing[c.framing], c.voice ? '口播' : '字幕', c.support === false ? '无支架' : ''].filter(Boolean).join(' · ');
  const content: Content = {
    audience: story.audience, scene: story.scene, angle: seed.angle || story.angle,
    need: seed.need ?? story.need, promise: story.title, proof: story.proof,
    first_shot: first.action, opening_line: first.line, on_set: onsite.action,
    materials: Array.from(new Set(['手机', ...story.materials.split('、')])).join('、'),
    approach: format + ' · ' + style,
    observe: story.observe, result: null,
  };
  return {
    id: 'v' + version + '-' + key + '-' + c.method, constraints: c, content,
    storytelling: { kind, style, format, structure: frames.map(f => f.name).join(' → ') },
    scope: story.scope, result_prompt: story.result, storyboard: frames, shots: frames.map(f => f.action),
  };
}

export function newDraft(account: string, seed: Seed, c: Constraints): TopicDraft {
  const plan = preview(seed, c, 1);
  const key = baseKey(seed);
  const decision = seed.decision ?? { direction: key, rationale: '', original_question: stories[key]?.title ?? plan.content.promise };
  const source = seed.entry_kind === 'blank' ? 'local_rule' : seed.entry_kind === 'signal' && !seed.angle && seed.source_refs?.length ? 'reference' : 'user';
  const field_meta: Meta = { raw_input: { source, locked: true } };
  for (const key of fields) {
    field_meta['content.' + key] = {
      source: (key === 'angle' && seed.angle) || (key === 'need' && seed.need) ? 'user' : 'local_rule',
      locked: Boolean((key === 'angle' && seed.angle) || (key === 'need' && seed.need)),
    };
  }
  for (const k of Object.keys(c)) field_meta['constraints.' + k] = { source: 'user', locked: true };
  for (const r of seed.source_refs || []) field_meta['source_refs.' + r.record_id] = { source: 'reference', locked: true };
  return {
    id: crypto.randomUUID(), project_id: PROJECT, account_id: account, entry_kind: seed.entry_kind, decision,
    raw_input: seed.raw_input, source_refs: seed.source_refs || [], follow_up: seed.follow_up ?? null,
    version: 1, status: 'draft', constraints: c, content: plan.content, field_meta,
    preview: { input_version: 1, candidates: [plan] }, selected_candidate_id: plan.id, confirmation: null,
  };
}

export function selected(draft: TopicDraft) {
  return draft.preview?.candidates.find(item => item.id === draft.selected_candidate_id);
}

export function recalculate(draft: TopicDraft, c: Constraints) {
  const seed = {
    ...draft,
    angle: draft.field_meta['content.angle']?.locked ? draft.content.angle : undefined,
    need: draft.field_meta['content.need']?.locked ? draft.content.need : undefined,
  };
  return preview(seed, c, draft.version);
}

export function applyPlan(draft: TopicDraft, plan: Candidate, replace: Field[] = []): TopicDraft {
  const content = { ...plan.content };
  const meta = { ...draft.field_meta };
  for (const key of fields) {
    const path = 'content.' + key;
    if (replace.includes(key)) meta[path] = { source: 'local_rule', locked: false };
    if (meta[path]?.locked) content[key] = draft.content[key];
  }
  const simultaneous = plan.storyboard?.[0].capture_order === 1;
  if (simultaneous) {
    if (!meta['content.on_set']?.locked) content.on_set = content.first_shot;
    if (!meta['content.first_shot']?.locked) content.first_shot = content.on_set;
  }
  const board = plan.storyboard?.map((s, i) => {
    const action = i === 0 ? content.first_shot : s.action;
    const onsite = s.capture_order === 1 && meta['content.on_set']?.locked;
    const line = i === 0 ? content.opening_line : s.line;
    const resolved = onsite && i !== 0 ? content.on_set : action;
    return { ...s, action: resolved, line, tile: resolved === s.action ? s.tile : -1 };
  });
  const next = { ...plan, content, storyboard: board, shots: board?.map(s => s.action) ?? plan.shots };
  return {
    ...draft, status: 'draft', content, constraints: plan.constraints, field_meta: meta,
    preview: { input_version: draft.version, candidates: [next] }, selected_candidate_id: plan.id,
  };
}

export function conflict(draft: TopicDraft) {
  const c = draft.constraints;
  if (!c.materials.trim()) return '还没确定手边的材料，请补充一件能拍到的物品。';
  const key = activeKey(draft, c.minutes);
  if (shortened[key] === 'prep' && !cooker.test(c.materials)) return '缺少电饭锅。补充材料，或改为 10 分钟只拍备菜。';
  if (selected(draft)?.storyboard?.[0].capture_order === 1 && draft.content.on_set !== draft.content.first_shot) {
    return '当前开场就是现场第一镜，两处手改不一致。请保留其中一个，或改为同一动作。';
  }
  const claims = fields.filter(k => ['promise','proof','first_shot','opening_line','on_set','approach'].includes(k))
    .map(k => draft.content[k]).join(' ');
  if (key === 'prep' && outsidePrep.test(claims)) return '手改内容超出备菜范围。替换冲突项、修改原文或恢复 45 分钟。';
  if (c.framing === 'hands' && /正面出镜|拍脸|露全脸/.test(claims)) return '手改内容与只拍手冲突，请修改镜头或放宽出镜限制。';
  return '';
}

export function framesOf(plan: Candidate): Shot[] {
  return plan.storyboard ?? plan.shots.map((action, i) => shot(-1, i+1, i ? 5 : 3, '原草稿镜头 ' + (i+1),
    '按原草稿构图', action, i ? action : plan.content.promise, plan.content.proof, '保留可核查的原片'));
}
export function duration(frames: Shot[]) {
  return frames.reduce((sum, s) => sum + s.film_seconds, 0);
}
