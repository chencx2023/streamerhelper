export interface Signal {
  id: string;
  title: string;
  tile: number;
  platform: string;
  time: string;
  source: string;
  event: string;
  comment?: string;
  need: string;
  emotion: string;
  structure: string;
  fit: string;
  trend?: [number, number];
}

// Local originals. A trend counts saved sample posts about the same event in two equal windows.
export const signals: Signal[] = [
  {
    id: 'one-pot', title: '一锅焖饭，真能少洗碗吗？', tile: 0, platform: '抖音', time: '18:20', source: '小禾的下班餐',
    event: '我把米、鸡腿和香菇放进同一口锅。晚饭只用了一个锅，备菜时用的碗没拍进去。',
    comment: '能不能把水槽也拍一下？我最怕吃完还要洗一堆。',
    need: '想知道省掉做饭步骤后，收拾起来到底麻不麻烦', emotion: '期待下班能轻松一点，又担心麻烦只是挪到了饭后。',
    structure: '成品先出场，再逐样放入食材，用一口锅串起全过程。',
    fit: '你有电饭锅，可以补拍原作没拍的水槽。', trend: [3, 7],
  },
  {
    id:'after-nine', title:'九点，留给自己一盏厨房的灯', tile:39, platform:'小红书', time:'18:00', source:'夜归的人',
    event:'门锁响了，画面直接跳到窗边的一碗面。全片没有旁白。', comment:'我也是，到家总要先在门口坐一会儿。',
    need:'在一个人的晚餐里找到陪伴', emotion:'进门的一瞬间，疲惫才涌上来。', structure:'声音先于画面，冷色的窗外对照暖色的餐桌。',
    fit:'用钥匙声和烧水声，拍出进门到开火之间的心情。', trend:[2,4],
  },
  {
    id:'lunchbox', title:'选饭盒，为什么要把包也带去？', tile:42, platform:'B站', time:'17:50', source:'第一份工作',
    event:'作者同一只通勤包试装了三款饭盒，展示拉链能否闭合。', need:'想在下单之前排除不合适的饭盒',
    emotion:'刚上班，担心买回家的东西用不上。', structure:'先展示放不下的窘境，再展示平放的办法。', fit:'用你的包示范，还能补上加热和清洁。',
  },
  {
    id: 'prep', title: '把备菜压缩到一个案板上', tile: 1, platform: '小红书', time: '17:40', source: '南瓜小食记',
    event: '这次备菜从洗菜拍到最后一刀，切完的蔬菜放到案板两侧。', comment: '切到一半，案板放不下了怎么办？',
    need: '想用有限台面备齐食材', emotion: '厨房太小，越忙越乱。', structure: '从拥挤的台面切回第一步，逐步示范分区。', fit: '只要一块案板，手部特写就能说清。', trend: [2, 5],
  },
  {
    id: 'drawer', title: '小厨房的抽屉，越收纳越难找？', tile: 6, platform: 'B站', time: '16:05', source: '半米空间',
    event: '我把抽屉从按颜色分类改成了按使用频率分类，展示了两种布局。', need: '希望拉开抽屉就找到常用工具',
    emotion: '整理好看的抽屉，用起来可能并不顺手。', structure: '先拍找东西的手，再俯拍分类，最后重做一遍。', fit: '用手机俯拍自家抽屉就能对比。', trend: [4, 6],
  },
  {
    id:'diary', title:'我把第一天的便当照片翻出来了', tile:47, platform:'抖音', time:'15:50', source:'小周的饭盒',
    event:'一组便当照片，从复杂造型逐渐变成了家常菜。', comment:'后来不压小花了，是因为没时间了吗？',
    need:'理解长期带饭的人如何取舍', emotion:'想把每一天过得漂亮，也想留点力气。', structure:'相同角度对照过去和现在。',
    fit:'从你以前的照片，讲到今天为什么把模具收起来。',
  },
  {
    id:'quiet', title:'一个人吃晚饭，也要摆好筷子吗？', tile:-1, platform:'小红书', time:'15:40', source:'一人食手记',
    event:'一段文字手记，记录加班后给自己摆碗筷的习惯。没有附图。', need:'找到一个从工作切换回生活的仪式',
    emotion:'安静下来才有回家的感觉。', structure:'用一个问题引出习惯，再回到当下。', fit:'拍放下筷子那一秒，不用露脸。',
  },
  {
    id: 'scissors', title: '切葱换成剪葱，能省哪一步？', tile: 2, platform: '抖音', time: '15:30', source: '小满厨房',
    event: '我拿厨房剪直接把葱剪进碗里，没拍工具清洗过程。', comment: '剪刀缝里会不会更难洗？',
    need: '想知道厨房剪是否真的好收拾', emotion: '少拿一件工具，未必少花时间。', structure: '直接展示剪葱入碗，用一个动作省略中间步骤。', fit: '有菜刀和厨房剪就能验证，不用露脸。',
  },
  {
    id: 'train', title: '早高峰换乘，时间都去哪了？', tile: 7, platform: '小红书', time: '14:10', source: '通勤备忘录',
    event: '我记录了进站、换乘、出站三个时间点，发现等车和走路很难凭感觉分开。', comment: '能单独计一下换乘要走多久吗？',
    need: '通勤时想把出门时间算得更准', emotion: '匆忙赶车却不知道时间花在哪里。', structure: '用三个时间点重走一段路，镜头只对着自己的手和计时器。', fit: '只拍手机计时记录，避开路人正脸。', trend: [1, 4],
  },
  {
    id: 'bento', title: '带饭到公司，怎么装才不串味？', tile: 5, platform: 'B站', time: '13:00', source: '午饭时间',
    event: '同一份午餐，我分别用了隔层盒和普通饭盒打包，拍下开盒时的样子。', need: '带饭时想让主食保持原来的口感',
    emotion: '期待午饭，打开饭盒却发现汤汁混在一起。', structure: '先看开盒细节，再回看分装，交代比较条件。', fit: '带上常用饭盒，用同样的菜做两份对照。',
  },
  {
    id: 'timer', title: '电饭锅预约，出门前要准备什么？', tile: 4, platform: '抖音', time: '12:45', source: '一人一锅',
    event: '视频记录了在面板上设置预约的过程，未展示实际完成时间。', need: '想出门前快速设好预约', emotion: '按完按钮还是怕设错时间。',
    structure: '从面板数字切入，回放按钮顺序。', fit: '用自己的锅，近拍按键就能示范。',
  },
  {
    id: 'desk', title: '开工前整理书桌，有用吗？', tile: 8, platform: '小红书', time: '11:30', source: '桌边日记',
    event: '上班前我把桌面文具都归到左手边，记录了开工的第一步。', comment: '想看不整理的时候有什么差别。',
    need: '想减少开工前找东西的时间', emotion: '仪式感让人放松，也可能耽误开工。', structure: '同一项任务，换桌面布局再来一次。', fit: '只需桌面、文具和计时器。',
  },
];

// Evidence is deliberately separate from the editorial interpretation.
interface Brief {
  scene: string;
  gap: string;
  transfer: string;
  options: string[];
  search?: string;
  field: '做饭' | '收纳' | '出行';
}
export const briefs: Record<string, Brief> = {
  'after-nine': { field:'做饭', scene:'下班很晚才进门', gap:'从不想动到愿意做饭，是哪一刻？', transfer:'用声音连接两个动作，留出心情变化的空隙。', options:['emotion','late'] },
  lunchbox: { field:'做饭', scene:'第一次通勤带饭', gap:'除了尺寸还有哪些限制？', transfer:'按一天的顺序，每个场景回答一个问题。', options:['knowledge','fit'], search:'新人带饭买多大的饭盒' },
  diary: { field:'做饭', scene:'一个月后的午餐', gap:'照片之外发生了什么？', transfer:'用自己的旧照片开场，把转折放在照片外。', options:['personal','simple'] },
  quiet: { field:'做饭', scene:'晚归后的仪式', gap:'放下工作是哪一刻？', transfer:'选一个只有自己知道的归家习惯。', options:['emotion','late'], search:'独居怎么好好吃饭' },
  'one-pot': {
    field: '做饭', scene: '加班到家，只剩一顿饭的力气', gap: '一口锅做完，不等于只洗一件。还缺备菜和饭后的清单。',
    transfer: '把镜头从成品移到收尾，补上最容易被剪掉的代价。', options: ['count','timer','prep'],
  },
  prep: {
    field: '做饭', scene: '合租厨房只空出一块案板', gap: '案板以外用了几只碗？', transfer: '从有限的台面切入，把每件用过的工具排开。', options: ['prep','scissors'],
  },
  drawer: {
    field: '收纳', scene: '锅热了，还在第二层找削皮刀', gap: '好看和好拿，差了几次翻找？', transfer: '用手的动作衡量便利，把备菜工具也按使用顺序排一次。',
    options: ['drawer','access'], search: '小厨房抽屉怎么分区，常用工具才好拿',
  },
  scissors: {
    field: '做饭', scene: '只想给便当撒一点葱花', gap: '少拿一块板，真的少洗一件吗？', transfer: '给省事技巧加一组对照，再看实际代价。', options: ['scissors','prep'],
  },
  train: {
    field: '出行', scene: '早高峰多预留十分钟，还是担心迟到', gap: '通道里走的和站台上等的，分别用了多久？',
    transfer: '把走路和等车换成动手和等待，分段实测一顿饭的时间。', options: ['ride','platform','whole'],
  },
  bento: {
    field: '做饭', scene: '从家到工位，饭盒一路颠簸', gap: '两种饭盒走相同的路会渗汤吗？', transfer: '固定路程和份量，只改一种装法。', options: ['leak','pack'],
    search: '上班带饭怎么装才不串味',
  },
  timer: {
    field: '做饭', scene: '出门前匆忙按下预约键', gap: '屏幕显示的是时长还是完成时间？', transfer: '把容易按错的一步放大，保留操作原声。', options: ['dial','whole'],
  },
  desk: {
    field: '收纳', scene: '早会前要马上找到一支笔', gap: '整理本身花了多久？', transfer: '像记录开工准备一样，给饭前备菜单独留一段。', options: ['tidy','prep'],
  },
};

export function trend(s: Signal) {
  if (!s.trend) return '';
  const hour = Number(s.time.split(':')[0]);
  return '本地同题样本 · ' + (hour-2) + '–' + (hour-1) + ' 时 ' + s.trend[0] + ' 条 → ' + (hour-1) + '–' + hour + ' 时 ' + s.trend[1] + ' 条';
}
export function signalRef(s: Signal) {
  return { kind: 'signal' as const, record_id: s.id, url: null, locator: [s.platform, s.source, s.time].join(' · '),
    snapshot: s.title + ' — ' + s.event + (s.trend ? ' · ' + trend(s) : '') + (briefs[s.id].search ? ' · 示例搜索「' + briefs[s.id].search + '」' : '') };
}
export function commentRef(s: Signal) {
  return { kind: 'comment' as const, record_id: s.id + '-c1', url: null, locator: s.id + ' · 评论 1', snapshot: s.comment! };
}
