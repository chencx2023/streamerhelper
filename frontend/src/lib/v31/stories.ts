import { primary, question, shortTitle } from './samples';
import { shot, type Story } from './shot';
import { scripts } from './scripts';
export { shot, type Story } from './shot';

const overhead = '手机固定在台面上方，垂直俯拍';
const sink = '水槽侧上方，斜俯拍全景';
const side = '手机靠墙固定，侧面近景';
const start = shot(18, 1, 5, '从空案板开始', overhead, '先拍空案板，再放下菜刀和第一根胡萝卜。', '先把备菜用过的都留下。', '空台面和第一件工具同框', '从空板到第一刀连续拍全');
const cook = shot(15, 2, 5, '盛出焖饭', side, '从开盖拍到盛饭，把饭勺和碗留在画面里。', '内胆之外，还有盛饭用的。', '内胆、饭勺和实际用过的碗', '盛饭没有跳切，器具都看得清');
const finish = shot(16, 3, 3, '亮出水槽', sink, '俯拍饭后水槽，手指依次划过锅碗。', '一锅饭，真只洗一个锅？', '同一顿饭用过的所有器具', '清洗前拍全水槽，保留三秒');
const closing = shot(3, 4, 6, '逐件清点', sink, '洗好一件移出一件，最后再把件数写上去。', '这顿饭，一共要洗 __ 件。', '整段清点原片，每件只算一次', '能逐件复核，件数和台面一致');

const meal = {
  audience: '下班自己做饭的人', scene: '下班后做一顿带饭的晚餐',
  need: '想少收拾，又怕省了做饭步骤却多洗一堆碗',
};
const pantry = {
  audience: '厨房台面很小的租房族', scene: '晚饭前伸手找削皮刀',
  need: '想抽出就用，不想每次都翻乱刚整理好的抽屉',
};
const commute = {
  audience: '早高峰需要换乘的人', scene: '早高峰从闸机走到站台',
  need: '怕出门晚了赶不上车，又不想每天白白早起',
};
const pull = shot(26, 1, 4, '拉开抽屉', '手机固定在柜门侧面', '保持原样，单手拉开抽屉，先别整理。', '我要找的是削皮刀。', '拉开前后完整原貌', '把手和抽屉都在画面内');
const find = shot(22, 2, 3, '找不到的削皮刀', overhead, '俯拍翻找的手，别挡住被移开的东西。', '找把削皮刀，要挪几样？', '每次移开一件物品的动作', '翻找过程留有未加速原片');
const found = shot(23, 3, 6, '拿到目标', '抽屉正上方，手部特写', '举起削皮刀，对照原片数挪动次数。', '这次挪了 __ 件才拿到。', '目标物和被移动的物品', '同一物品只算一次');
const gate = shot(29, 1, 4, '记下起点', '闸机旁单手近拍，避开他人', '刷卡前记下时间，镜头只对着卡和闸机。', '刷卡进站，开始计时。', '本次路线、时段和刷卡时刻', '能回查起始时间，卡号不入镜');
const walk = shot(30, 2, 5, '走完换乘通道', '停稳后向前拍通道的纵深', '拍通道入口，收起手机走完，到站台时按分段。', '这段路，平时我从没单算过。', '通道的起点和终点记录', '同一次行程的分段时间可读');
const wait = shot(31, 3, 4, '分开等车时间', '站在安全线内，低角度拍地面', '在站台停稳，记下开始候车的时间。', '走到这里，才开始算等车。', '到达站台的时间点', '分段表在同一时钟上');
const train = shot(28, 4, 3, '车到停表', '站台安全线内，手部近景', '在车门打开时停表，拍手和列车。', '赶地铁，时间花在走还是等？', '开门时间和停表记录', '能辨认列车到站，时间有原始记录');
const count: Story = {
  ...meal, title: primary, angle: '清洗成本', scope: '备菜到饭后', opening: '先亮出水槽，再倒回备菜',
  proof: '从备菜到饭后，每用一件就留下。清洗时逐件移出，锅、碗和工具都计入。',
  materials: '电饭锅、案板、刀、食材、水槽', observe: '有没有人追问漏算了哪件工具', result: '本次需要清洗 __ 件厨具和餐具',
  frames: [finish, start, cook, closing],
};
const prep: Story = {
  ...meal, need: '想弄清备菜时，哪些工具可以少拿一次', title: shortTitle, angle: '备菜器具清点', scope: '只拍备菜', opening: '空案板起，切完菜立即清点',
  proof: '只跟拍备菜。工具用完摆在案板旁，切完最后一刀就停下清点。',
  materials: '案板、菜刀、胡萝卜、小碗', observe: '记录观众想省掉哪件备菜工具', result: '备菜共用 __ 件工具',
  frames: [
    shot(18, 1, 3, '第一件工具', overhead, '俯拍空案板，把菜刀放左边，胡萝卜放右边。', '还没下锅，已经用了几件？', '空板和第一件工具入画', '两侧留空，能看见手放下工具'),
    shot(19, 2, 5, '用一件留一件', side, '切胡萝卜，用过的小碗留在原处。', '切完一样，我就留下一件。', '每件用具实际用过的画面', '从落刀到装碗都在取景内'),
    shot(20, 3, 5, '停在备菜结束', overhead, '停在最后一刀，把用过的工具排开，手指逐一点数。', '光备菜就用了 __ 件。', '案板、刀、碗同框，按实物去重', '原片能复核件数，没用过的不计'),
  ],
};
const timer: Story = {
  ...meal, title: '吃完一锅焖饭，收拾厨房到底要多久？', angle: '清洗计时', scope: '开龙头到最后一件归架',
  opening: '先停表，再回看起止点', materials: '电饭锅、同一顿的用具、计时器',
  proof: '只算饭后清洗。打开水龙头时启动计时，最后一件放上沥水架时停止，保留连续原片。',
  observe: '观众是否追问浸泡和擦台面有没有计入', result: '实际清洗耗时 __ 分 __ 秒',
  frames: [
    shot(17, 3, 3, '亮出秒表', sink, '把停下的秒表举到水槽前，先挡住读数。', '饭吃完了，还得洗多久？', '终点读数的未遮挡原片', '秒表和水槽都清楚'),
    shot(16, 1, 5, '框定要洗的范围', sink, '吃完先别开水龙头，拍全这顿饭用过的锅碗。', '先看要洗的这一槽。', '全部待洗物品', '水槽全景连续三秒'),
    shot(17, 2, 7, '记录起止', side, '开龙头按表，洗完最后一件归架再停表，全程固定机位。', '从开龙头，算到最后一件归架。', '起点、停表和中间完整过程', '同一计时器，暂停原因另记'),
    shot(-1, 4, 4, '核对时间', '正对计时记录', '补拍起止时间，剪辑时再填读数。', '清洗用了 __ 分 __ 秒。', '最后读数', '用时与连续原片一致'),
  ],
};
const scissors: Story = {
  ...meal, title: question, scope: '两组等量备菜', angle: '只换切菜工具', opening: '两样工具并排，同量切两次',
  proof: '同菜谱、同份量、同样切法，只换菜刀和厨房剪，分别数要洗的用具。',
  materials: '两份等量食材、刀、案板、厨房剪', result: '菜刀组 __ 件，厨房剪组 __ 件',
  observe: '有人质疑哪项对照条件不一致',
  frames: [
    { ...shot(12, 1, 3, '摆出两组', overhead, '俯拍两份等量的葱，两边各放一种工具。', question, '两份等量的葱和两种工具', '原料分量、工具都可对照'), insert: 2 },
    shot(13, 2, 5, '菜刀组', overhead, '用刀切第一份葱，单独摆好用过的工具。', '先按平时的方式切。', '刀、案板和容器', '第一组单独留全景'),
    shot(2, 3, 5, '厨房剪组', overhead, '保持同样的取景和份量，只换剪刀切第二份。', '这次换厨房剪。', '第二组所有用具', '切到相同大小再停'),
    { ...shot(14, 4, 5, '两组核对', overhead, '左右两组按相同口径清点，包括装葱的碗。', '菜刀 __ 件，厨房剪 __ 件。', '两组实物清单', '两边都可复核才下结论'), insert: 12 },
  ],
};
const drawer: Story = {
  ...pantry, title: '抽屉收纳，削皮刀换个位置就好找吗？', scope: '同一抽屉前后对照', angle: '比较取物动作',
  opening: '从翻找的手切到顺手的位置', proof: '保留相同物件和起手位置，只把削皮刀移到前格。前后各取一次，数移开的物品。',
  materials: '抽屉、削皮刀、固定手机的支架', result: '移位前挪 __ 件，移位后挪 __ 件', observe: '大家最想把哪件东西挪到前格',
  frames: [find, pull,
    shot(25, 3, 5, '只改一个位置', overhead, '把削皮刀换到最前格，其他东西留在原位。', '我只把它挪到手边。', '相同物品清单', '能对照改变前后布局'),
    shot(23, 4, 6, '原位再拿一次', overhead, '关好抽屉，从同一位置重做一次，完整拍到拿起。', '换前挪 __ 件，换后挪 __ 件。', '两次从拉开到拿到的原片', '两段按同一标准清点')],
};
const access: Story = {
  ...pantry, title: '抽屉收纳前，找削皮刀要挪几样？', scope: '只拍一次取物', angle: '记录取物障碍',
  opening: '先让观众跟着找，再揭晓位置', proof: '保持抽屉原样，只记录一次翻找。按拿到前挪开的不同物品计数。',
  materials: '原样抽屉、削皮刀', result: '找到前挪开 __ 件', observe: '评论里哪件东西也总找不到', frames: [find, pull, found],
};
const ride: Story = {
  ...commute, title: '早高峰通勤，走路和等车哪个更久？', scope: '一次进站到上车', angle: '分段计时',
  opening: '先亮秒表，再拆解一段通勤', proof: '刷卡起表、到站台分段、车门开停表。只比较本次步行和等车的用时。',
  materials: '交通卡、分段计时器、一次通勤记录', result: '步行 __ 分 __ 秒，等车 __ 分 __ 秒', observe: '有人想单独看哪段换乘路',
  frames: [train, gate, walk, wait,
    shot(27, 5, 5, '复核两个区间', '坐稳后朝窗外拍，后期叠加时间', '核对三个时刻，分别算出步行和等车用时。', '这趟走了 __ 分，等了 __ 分。', '同一班次的三个时刻', '两段之和与总表一致')],
};
const platform: Story = {
  ...commute, title: '通勤到站台后，这趟车要等多久？', scope: '仅记录候车窗口', angle: '等车计时',
  opening: '从到车时刻倒回站台起点', proof: '安全线内站定起表，开门停表。到拍摄上限还没来就只报已等时长。',
  materials: '计时器、站台候车记录', result: '本次已等 __ 分 __ 秒，是否到车 __', observe: '记录评论提到的候车时段',
  frames: [
    { ...train, id: 's2', capture_order: 2, line: '光等这一趟车，要多久？', action: '拍计时器和等车背景，到车或到时限就停表。', evidence: '到车或截止时刻', done: '有可核查的终点' },
    { ...wait, id: 's1', capture_order: 1, line: '从我站定的这一刻起表。', action: '站稳后拍鞋尖和安全线，按下计时器。', evidence: '起始时刻' },
    shot(-1, 3, 5, '标明是否到车', '计时记录特写', '写下这次的时段和候车状态。', '我等了 __ 分 __ 秒。', '到车或截止时间', '没到车只标已等待时长')],
};
const whole: Story = {
  ...count, title: '下班做一锅饭，有多少时间真在忙？', scope: '动手、等待与清洗分段', angle: '借通勤分段法', opening: '把等车和走路换成等待和动手',
  materials: '电饭锅、食材、分段计时器', proof: '从第一刀起分段，合盖和开盖都按表，收拾完停表。把等待和动手分开记。',
  result: '动手 __ 分，等待 __ 分', observe: '观众想省下的是哪段时间',
  frames: [{ ...timer.frames[0], line: '做这顿饭，我忙了多久？' }, { ...start, line: '第一刀，开始算动手时间。' },
    { ...cook, action: '合盖和开盖各按一次分段，保留计时记录。', line: '这段是等饭的时间。', evidence: '两次分段读数', done: '分段及时间可回查' },
    { ...timer.frames[3], action: '收拾完按停，按分段表合计。', line: '动手 __ 分，等待 __ 分。', evidence: '全程分段记录' }],
};

const pack: Story = {
  ...meal, title: '带饭前，饭盒扣紧就不漏汤吗？', scope: '装盒后原地检查', angle: '封口检查', opening: '纸巾贴近盒盖，检查水印',
  proof: '常温清水模拟汤汁，标好水位，扣紧后在托盘上倾斜十秒。只说这次是否漏水。',
  materials: '饭盒、常温清水、托盘、纸巾', result: '封边纸巾 __ 处湿痕', observe: '是否有人追问携带途中会怎样',
  frames: [
    shot(5, 1, 3, '准备饭盒', overhead, '拿出空饭盒，掀开密封盖。','这个扣子真能防漏吗？','盒盖和密封条','密封条无遗漏'),
    shot(-1, 2, 5, '在托盘上倾斜', side,'标水位，扣紧后贴上纸巾，向一侧倾斜十秒。','我只用常温清水。','倾斜方向、时长和水位','纸巾全程在画面内'),
    shot(-1, 3, 5, '看纸巾', overhead,'摊平纸巾检查水印。','纸上有 __ 处湿痕。','同一张纸的前后状态','边缘无遮挡'),
  ],
};
const leak: Story = {
  ...pack, title: '同一段路，哪种饭盒容易渗汤？', scope: '同路程两盒对照', angle: '同路对照', opening: '两只饭盒一起放进通勤包',
  proof: '两盒装等量常温清水，同路同向携带，到达后分别检查封边的纸巾。', result: '普通盒 __ 处，隔层盒 __ 处湿痕',
  materials: '两种饭盒、等量常温清水、纸巾、通勤包', observe: '观众是否在意盒盖材质或摆放角度',
  frames: [
    shot(5, 1, 3, '准备出发', overhead,'从通勤包里取出两种饭盒。','带去公司，哪只会漏？','两只盒子的状态','能分清两只饭盒'),
    shot(-1, 2, 5, '等量装盒', overhead,'倒入等量清水，扣紧贴纸，保持方向相同。','只换盒子。','等量同向','装好后同框'),
    shot(-1, 3, 4, '到达开包', side,'抵达后先拍包内情况。','走的是同一段路。','同路同包','开包连续'),
    shot(-1, 4, 5, '核对纸巾', overhead,'分别取下纸巾并标明对应饭盒。','两份各有 __ 和 __ 处水印。','两张原始纸巾','水渍可辨认'),
  ],
};
const dial: Story = {
  ...meal, title: '预约上的数字，指几点还是几小时？', scope: '只读预约面板', angle: '读懂面板', opening: '从预约数字拉到旁边的单位',
  proof: '对照自家机型说明书，逐键拍到单位和提示灯，不外推到其他型号。', materials: '电饭锅、机型说明书',
  result: '这台锅的预约数字表示 __', observe: '记录被问到的机型差异',
  frames: [
    shot(-1, 1, 3, '面板特写', side,'拍清屏幕和数字旁的字。','这个数字是什么意思？','机型和单位','没有反光'),
    shot(-1, 2, 6, '逐键核对', side,'按说明书演示设置，拍到灯光变化。','先看这盏灯。','按键次序','从设置到取消连续'),
    shot(-1, 3, 4, '对照说明', overhead,'指出说明书对应位置。','这台锅显示的是 __。','同型号说明','说明和操作可核对'),
  ],
};
const tidy: Story = {
  ...pantry, title: '开工前清桌面，我要花几分钟？', audience: '早上赶着开工的人', scene: '坐到书桌前', need: '想更快地开始手头工作',
  scope: '只拍开工准备', angle: '准备计时', opening: '从落座的第一秒拍起',
  proof: '坐下起表，桌面腾出一张纸的空间就停表。只报告本次耗时。', materials: '书桌、纸笔、计时器',
  result: '整理用时 __ 分 __ 秒', observe: '有没有人想看不整理时的对照',
  frames: [
    shot(8, 1, 3, '坐下起表', side,'固定手机拍桌面，坐下开始计时。','清个桌面得多久？','整理前桌面','落座和计时同时可见'),
    shot(-1, 2, 6, '移开文具', overhead,'移开文具，放下一张纸。','只腾一张纸的地儿。','未跳剪的原片','纸能平铺'),
    shot(-1, 3, 4, '停表读数', side,'停表后把读数靠近镜头。','这次花了 __ 分 __ 秒。','起止时刻','数字清楚'),
  ],
};
const countPair: Story = {
  ...count, title: '同样一顿焖饭，备菜少用一个碗，最后能少洗吗？',
  angle: '对照分装方式', scope: '两次同份量记录', opening: '两次水槽清单并排看',
  proof: '先备好上次的逐件记录。这次同菜谱、同份量，只把备菜小碗换成案板分区，两次都从备菜数到饭后。',
  materials: count.materials + '、上次同份量烹饪原片及清单',
  result: '上次 __ 件，本次 __ 件', observe: '观众能否从两份清单复核减少的是哪件',
  frames: [
    { ...finish, line: '少拿一个碗，就少洗一件吗？', action: '水槽俯拍，与上次的清单并排。', evidence: '两个同份量的水槽全景', done: '两次清单都在，差别可指认' },
    { ...start, line: '这次只改一样。', action: '先核对上次清单，把同份量食材分放到案板两侧。', evidence: '两份材料和分装差别' },
    cook, { ...closing, action: '把本次逐件移出，按同一口径比对两次清单。', line: '上次 __ 件，这次 __ 件。', evidence: '两次完整记录，缺一次只能报本次件数' },
  ],
};

const timedPair: Story = {
  ...timer, title: '一样的锅碗，先洗小件能快多少？', scope: '两次清洗计时', angle: '只换清洗顺序',
  proof: '对照上次同样的餐具、油污和水流，改为先洗小件。都从打开水龙头算到最后一件归架。',
  materials: timer.materials + '、上次同条件清洗的原片和用时',
  result: '原顺序 __ 秒，先小件 __ 秒', observe: '有没有人指出两次起止不一致',
  frames: [
    { ...timer.frames[0], line: '先洗小件，会快一点吗？', action: '让两次停表记录同框，先遮住结果。' },
    { ...timer.frames[1], action: '先和上次的待洗清单核对，记下水流和油污状态。' },
    { ...timer.frames[2], action: '开水龙头按表，从小件洗到大件，归架停表。' },
    { ...timer.frames[3], action: '让两次计时记录同框，标注差异。', line: '原来 __ 秒，这次 __ 秒。', evidence: '两次可查的起止点和原片' },
  ],
};
const commutePair: Story = {
  ...ride, title: '同一站换个入口，走到站台要多久？', scope: '同站两次记录', angle: '只换进站口',
  materials: ride.materials + '、同一时段另一入口的原始计时', result: '原入口 __ 秒，新入口 __ 秒',
  proof: '同一站、相近时段和步速，分别从两个入口刷卡计时，到同一站台位置停表，客流差异另记。',
  frames: [
    { ...train, name: '亮出两次计时', action: '站定后拍本次秒表，叠加另一入口的计时。', line: '换个入口，会少走多久？', evidence: '两个入口、同一终点', done: '两条记录均可追溯' },
    { ...gate, action: '先调出原入口的记录，这次只换进站口，刷卡起表。' },
    { ...walk, line: '还是这个站台。' },
    { ...wait, action: '走到同一站台位置停表，记下客流差异。', line: '走到这里停表。', evidence: '同一终点的两次时间' },
    { ...ride.frames[4], action: '核对起止时刻并排展示。', line: '原入口 __ 秒，新入口 __ 秒。', evidence: '两段完整记录', done: '仅比较这两次步行' },
  ],
};
const platformPair: Story = {
  ...platform, title: '同一站早出门五分钟，会少等吗？', scope: '同站两次候车', angle: '改变出发时刻',
  materials: platform.materials + '、同站同方向上次候车原片',
  proof: '同类工作日、同站同方向，早出门五分钟。两次都从站定算到车门开，若超时只报已等时长。',
  result: '上次等 __ 分，这次等 __ 分',
  frames: [
    { ...platform.frames[0], line: '早出门，能少等吗？', action: '站定后让两次候车记录同框。' },
    { ...platform.frames[1], action: '先对照上次出发时间，站定起表，开门或到上限停。' },
    { ...platform.frames[2], action: '标出两次候车结果和是否到车。', line: '上次等 __ 分，这次等 __ 分。' },
  ],
};
export const costs: Record<string, 10 | 45> = {
  emotion: 45, knowledge: 45, personal: 45, late: 10, fit: 10, simple: 10, coldOpen: 45,
  count: 45, timer: 45, whole: 45, prep: 10, scissors: 10, drawer: 45, access: 10,
  ride: 45, platform: 10, pack: 10, leak: 45, dial: 10, tidy: 10,
};
export const stories: Record<string, Story> = { ...scripts, count, timer, prep, scissors, drawer, access, ride, platform, whole, dial, tidy, pack, leak };
export const shortened: Record<string, string> = { emotion: 'late', knowledge: 'fit', personal: 'simple', coldOpen: 'quickOpen', count: 'prep', timer: 'prep', whole: 'prep', drawer: 'access', ride: 'platform', leak: 'pack' };
export const longer: Record<string, string> = { late: 'emotion', fit: 'knowledge', simple: 'personal', prep: 'count', access: 'drawer', platform: 'ride' };
export const comparisons: Record<string, Story> = {
  count: countPair, timer: timedPair, prep: scissors, scissors, drawer, access: drawer,
  ride: commutePair, platform: platformPair, whole: timedPair, leak, pack: leak,
};
