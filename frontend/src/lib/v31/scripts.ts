import { shot, type Story } from './shot';
import type { Candidate, Constraints } from './types';

const emotion: Story = {
  title: '回家已经九点了，我还是给自己做了顿饭。',
  audience: '加班后独自回家的人', scene: '夜里九点的门口和厨房', angle: '用声音写一段独居日记',
  scope: '进门到坐下', need: '在熟悉的小动作里，看见疲惫也值得被照顾',
  opening: '从钥匙落在桌上的一声开始', proof: '先听见钥匙碰桌，再听见汤咕嘟响。让一双筷子慢慢放下，给这一天一个停顿。',
  materials: '钥匙、台灯、番茄面、一副碗筷', result: '', observe: '有人说起自己回家后也会做的小事吗？记下他们提到的那个声音。',
  frames: [
    shot(35, 1, 3, '钥匙落桌', '玄关桌面平视，靠近落点', '放下钥匙，手在桌上多停一秒，收住那声轻响。', '到家的时候，已经九点了。', '钥匙声和停顿', '松手动作完整，能听见碰响'),
    shot(36, 2, 2, '点灯', '开关侧后方，留半扇窗', '伸手按开厨房的灯，让画面从暗变亮。', '差一点，就想直接睡了。', '屋里亮起的瞬间', '灯亮前后各有半秒'),
    shot(37, 3, 3, '拿起番茄', '固定在料理台边，近景', '伸手挑起一个番茄，带到台面中央。', '但还有一颗番茄。', '做饭的念头', '手和番茄清楚入画'),
    shot(38, 4, 4, '汤沸了', '灶台侧面，远离热源', '用筷子拨开面条，留几秒翻滚的汤声。', '厨房慢慢热了起来。', '沸腾声接替钥匙声', '能看清面条，汤声没有被盖住'),
    shot(39, 5, 4, '一个人的餐桌', '窗边侧拍，碗和筷子同框', '把筷子慢慢放到碗前，停在上升的热气上。', '今天也好好吃饭了。', '一双筷子和窗外的灯', '桌面静止后还能看到热气'),
  ],
};

const knowledge: Story = {
  title: '第一次带饭上班，选饭盒之前先想清楚这三件事。',
  audience: '刚工作、准备开始带饭的人', scene: '出门、午休、洗盒子', angle: '沿着工作日选饭盒',
  scope: '三个使用场景', need: '判断饭盒能不能装、在哪里热、好不好洗', opening: '三只饭盒上桌，让日常场景出题',
  proof: '带着通勤包试尺寸，按说明确认加热条件，最后翻开盖子看密封圈好不好清理。',
  materials: '候选饭盒、通勤包、产品说明、盒盖', result: '', observe: '观众还在追问哪一种使用环境？按通勤、加热、清洗归类。',
  frames: [
    shot(41, 1, 3, '三只饭盒', '桌边斜俯拍，放在窗边', '把三只不同的饭盒放到桌上，手指依次点过。', '第一次带饭，先别急着选款式。', '三个日常问题', '各个盒子的大小都能分辨'),
    shot(42, 2, 4, '装得下吗', '包口上方，跟住盒盖', '拿平时的包试装，看能否平放并拉上拉链。', '第一，通勤包能平放它吗？', '平放后的包口和拉链', '能看到包口有没有被撑住'),
    shot(43, 3, 5, '在哪加热', '微波炉旁侧拍，不启动机器', '在炉门旁比划容量，另拍盒身和盒盖的使用说明。', '第二，公司怎么热饭？盒身和盖子分开看说明。', '实物说明和可用设备', '说明拍清楚，不凭外观判断'),
    shot(44, 4, 4, '清洗死角', '盒盖内侧微距', '指给镜头看密封圈的凹槽，演示这只盒盖怎么清理。', '第三，汤汁进了缝，好洗吗？', '密封圈与盒盖的接缝', '凹槽对焦清晰'),
    shot(46, 5, 3, '带走清单', '饭盒与通勤包同框', '盖上饭盒，在画面一侧留出三行字的位置。', '装得下、能加热、好清洗。按自己的一天选。', '三个选择标准', '清单有足够阅读时间'),
  ],
};

const personal: Story = {
  title: '带饭一个月后，我放弃了精致便当。',
  audience: '曾经把带饭当成打卡任务的人', scene: '便当照片和今天的饭盒', angle: '说出我放下的标准',
  scope: '最初的期待到今天的决定', need: '听到一种允许自己做得简单一点的选择', opening: '从最喜欢的一张旧照讲起',
  proof: '最喜欢的兔子饭团、拍照后满桌的碗、收进抽屉的模具。让这三样东西解释我为什么改变主意。',
  materials: '自己的旧便当照、花模、便当盒、今天的家常菜', result: '', observe: '有人讲述自己放弃或坚持的理由吗？把不同经历分开记。',
  frames: [
    shot(47, 1, 3, '第一天的照片', '原照片全屏，保留边角', '选出自己最喜欢的便当旧照，从饭团慢慢拉远。', '一个月前，这是我理想中的午饭。', '本人当时的照片', '能看清当初花心思的细节'),
    shot(48, 2, 4, '花形胡萝卜', '案板上方特写', '重现用模具压出胡萝卜花的动作，标明是回忆重现。', '连胡萝卜都得开花。', '自己做过的小动作', '压下和拿起模具都拍到'),
    shot(49, 3, 4, '照片之外', '退后一步，俯拍整张桌子', '拍自己做完造型要收拾的台面，切走前停一拍。', '可照片里，从来没有这张桌子。', '经历中的转折', '交代清楚制作后的现场'),
    shot(50, 4, 3, '收起模具', '抽屉正上方', '把花模放回抽屉，拍到手离开。', '我想坚持的是带饭。', '这次做出的选择', '模具收好，手退出画面'),
    shot(51, 5, 5, '今天的午餐', '沿用旧照的角度与桌布', '用相同构图展示今天的一盒家常菜。', '一盒番茄炒蛋，也够我期待中午了。', '个人观点落在实物上', '新旧便当能对照，保留真实差异'),
  ],
};

function excerpt(base: Story, title: string, scope: string, proof: string, materials: string, indices: number[], lines: string[]): Story {
  const frames = indices.map((j,i) => ({ ...base.frames[j], capture_order: i+1, line: lines[i] }));
  if (base===knowledge) {
    frames[1] = { ...frames[1], name:'比一比盒底', action:'拿出候选饭盒，贴着通勤包底部比尺寸。', evidence:'包底和盒底', done:'包底与候选饭盒同时入画' };
    frames[2] = { ...frames[2], name:'留出拉链空间', action:'装入平时要带的东西，在包口试拉一次。', evidence:'包口是否留有空间', done:'能看到拉链是否合上' };
  }
  return { ...base, title, scope, proof, materials, frames, opening: frames[0].action };
}
export const scripts: Record<string, Story> = {
  emotion, knowledge, personal,
  late: excerpt(emotion, '忙到九点，我还是打开了厨房的灯。', '进门后的三个动作', '只拍钥匙声、开灯和拿起番茄的手，停在决定做饭的那一刻。',
    '钥匙、灯、番茄', [0,1,2], ['一个人回家。','今晚，还是把灯打开了。','我想给自己做顿饭。']),
  fit: excerpt(knowledge, '选饭盒，先带上你的通勤包。', '只试尺寸', '用自己的包试放，拍清盒身能否平放、拉链能不能合上。',
    '通勤包、候选饭盒', [1,0,4], ['你上班带的包，装得下它吗？','把盒底和包底放在一起比一比。','记得留出拉链的空间。']),
  simple: excerpt(personal, '今天，我把便当模具收起来了。', '一只模具的去留', '旧照接上收起花模的动作，说出现在想留下的习惯。',
    '自己的旧便当照、花模', [0,3], ['曾经，我最在意便当里的小花。','现在我只想好好带饭。']),
};
type Kind = NonNullable<Candidate['storytelling']>['kind'];
export const forms: Record<string, Kind> = { emotion: 'emotion', late: 'emotion', knowledge: 'knowledge', fit: 'knowledge', personal: 'personal', simple: 'personal', own: 'open', coldOpen: 'open', quickOpen:'open' };
export const genre = {
  emotion: ['情绪共鸣', '共鸣细节', '声音日记', '今天的我', '倒叙入场'],
  knowledge: ['知识分享', '能学会什么', '场景清单', '新手提问', '答案先行'],
  personal: ['个人故事', '经历与转折', '回忆手记', '第一人称', '从今天倒叙'],
  test: ['生活实测', '拿什么证明', '悬念实测', '生活化分享', '顺序记录'],
  open: ['自由创作', '表达重点', '现场记录', '自述开场', '细节先行'],
};
export function formats(kind: Kind) {
  const [, , test, explain, sequence] = genre[kind];
  return { test, sequence, explain } satisfies Partial<Record<Constraints['method'], string>>;
}
export function narrative(s: Story, method: Constraints['method'], kind: Kind) {
  if (method === 'test') return s;
  const frames = s.frames.map(f => ({ ...f }));
  if (method === 'sequence') {
    const last = frames[frames.length - 1];
    const line = kind === 'knowledge' ? '挑饭盒，我先看能不能带出门。' : kind === 'personal' ? '这是我现在的选择。' :
      kind === 'emotion' ? '今天，想对自己好一点。' : '想把这一刻留下来。';
    return { ...s, proof: '先给结尾一个近景，再回到最初。' + s.proof,
      frames: [{ ...last, capture_order: frames.length + 1, name: '开头闪回', line, action: '补一个特写。' + last.action }, ...frames] };
  }
  const intro = { emotion: '你也有过累得不想开灯的晚上吗？', personal: '我把自己最喜欢的模具收了起来。', knowledge: '我刚上班时，买饭盒先看颜值。你呢？', open: '有件事，我想从自己说起。', test: '' };
  frames[0].line = s.scope === '只试尺寸' ? '我的第一个饭盒，连包都放不进去。' : intro[kind];
  frames[0].action = '留白给第一人称字幕。' + frames[0].action;
  return { ...s, frames, proof: '先说自己的感受，再让动作接上。' + s.proof };
}
