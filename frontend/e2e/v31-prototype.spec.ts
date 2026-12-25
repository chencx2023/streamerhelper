import { expect, test, type Page } from '@playwright/test';
import { defaults } from '../src/lib/v31/samples';
import { framesOf, methods, preview } from '../src/lib/v31/planner';
import { stories } from '../src/lib/v31/stories';
import { briefs, signals } from '../src/lib/v31/signals';
import type { TopicDraft, Constraints } from '../src/lib/v31/types';
import { localAdapter } from '../src/lib/v31/local';
import sample from '../../docs/contracts/v3_1/idea.json';

const original = '想拍点下班带饭的东西';
const full = '一锅焖饭，真的只洗一个锅？';
const short = '焖饭还没开始，我已经用了几件厨具？';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

const network = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, baseURL }) => {
  const leaks: string[] = [];
  network.set(page, leaks);
  page.on('pageerror', err => leaks.push(err.message));
  page.on('websocket', socket => {
    if (!socket.url().includes('/_next/webpack-hmr')) leaks.push('unexpected socket');
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL!).origin || url.pathname.startsWith('/api/')) {
      leaks.push(url.origin + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
});
test.afterEach(({ page }) => { expect(network.get(page)).toEqual([]); });

async function draft(page: Page) {
  await expect(page).toHaveURL(/\/topics\//);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  return page.evaluate<TopicDraft>(() => {
    const id = location.pathname.split('/').pop();
    const key = Object.keys(localStorage).find(k => k.endsWith(':draft:' + id))!;
    return JSON.parse(localStorage.getItem(key)!).draft;
  });
}

async function idea(page: Page, text = original) {
  await page.goto('/');
  await page.getByLabel('创作想法或视频链接').fill(text);
  await button(page, '生成选题').click();
  await expect(page).toHaveURL(/\/topics\//);
}

test('D · 改时间先看变化，再应用、撤销、恢复与确认', async ({ page }) => {
  await idea(page);
  await expect(page.getByRole('heading', { name: full })).toBeVisible();
  await button(page, '10 分钟').click();
  await expect(page.getByRole('dialog')).toContainText(short);
  await button(page, '应用变化').click();
  await expect(page.getByRole('heading', { name: short })).toBeVisible();
  await button(page, '撤销').click();
  await expect(page.getByRole('heading', { name: full })).toBeVisible();
  await button(page, '10 分钟').click();
  await button(page, '应用变化').click();
  await page.reload();
  await expect(page.getByRole('heading', { name: short })).toBeVisible();
  await button(page, '就拍这条').dblclick();
  await expect(page.getByRole('heading', { name: '分镜预览' })).toBeVisible();
  await expect(page.getByTestId('shots')).not.toContainText(/成饭|焖熟|整顿|水槽/);
  const frames = await page.getByTestId('shots').locator('.sheet-2 > span').evaluateAll(
    items => items.map(el => getComputedStyle(el).backgroundPosition)
  );
  expect(new Set(frames).size).toBe(3);
  const d = await draft(page);
  expect(d).toMatchObject({ version: 5, entry_kind: 'idea', raw_input: original, status: 'ready', confirmation: null });
  expect(d.preview?.candidates[0].shots).toHaveLength(3);
  await button(page, '返回选题').click();
  await button(page, '继续拍摄').click();
  expect((await draft(page)).version).toBe(d.version);
});

const narratives = [
  ['每天下班回家都很累，明明只有自己一个人，却还是想认真做顿饭。','回家已经九点了，我还是给自己做了顿饭。','emotion','钥匙','声音','倒叙入场'],
  ['想教刚工作的年轻人怎么选饭盒。','第一次带饭上班，选饭盒之前先想清楚这三件事。','knowledge','通勤包','环境','新手提问'],
  ['坚持带饭一个月，我发现自己不喜欢做精致便当。','带饭一个月后，我放弃了精致便当。','personal','模具','理由','第一人称'],
] as const;
for (const [input,title,kind,key,observe,alternative] of narratives) {
  test('M1.2 · ' + kind + ' 的表达结构、条件和标题保护', async ({ page }) => {
    await idea(page,input);
    const d = await draft(page);
    expect(d.content.promise).toBe(title);
    expect(d.content.proof).toContain(key);
    expect(d.content.observe).toContain(observe);
    expect(d.content).toMatchObject({result:null});
    expect(d.preview!.candidates[0].storytelling?.kind).toBe(kind);
    expect(d.preview!.candidates[0].storyboard!.every(s=>s.tile>=35)).toBe(true);
    await expect(page.locator('.onset')).toHaveCount(1);
    await expect(page.locator('.shot-notes')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'同条件对比'})).toHaveCount(0);
    await page.locator('.studio-title h1 button').click();
    await page.getByLabel('编辑作品标题').fill('我的标题 · '+title);
    await button(page,'保存并锁定').click();
    await button(page,'编辑开场字幕').click();
    await page.getByLabel('编辑字幕',{exact:true}).fill('我想说的是自己的经历。');
    await page.keyboard.press('Enter');
    await button(page,alternative).click();
    await button(page,'应用变化').click();
    await button(page,'拍摄条件').click();
    await button(page,'没有支架').click();
    await expect(button(page,'不录口播')).toHaveAttribute('aria-pressed','true');
    await page.getByRole('dialog').getByRole('button',{name:'10 分钟',exact:true}).click();
    await button(page,'预览变化').click();
    await button(page,'应用变化').click();
    await page.reload();
    const after=await draft(page);
    expect(after.content.promise).toBe('我的标题 · '+title);
    expect(after.content.approach).toContain('无支架');
    expect(after.content.approach).toContain('字幕');
    expect(after.field_meta['content.opening_line'].locked).toBe(true);
    const frames=after.preview!.candidates[0].storyboard!;
    expect(frames[0].line).toBe('我想说的是自己的经历。');
    expect(frames[0].camera).toMatch(/单手|靠稳/);
    expect(frames.length).toBeLessThan(d.preview!.candidates[0].shots.length);
    expect(after.content.proof).not.toContain('计时');
  });
}

test('M1.2 · 连续预演、暂停、跳镜、重播与明确采纳', async ({ page }) => {
  for (const [input] of narratives.slice(0,2)) {
    await idea(page,input);
    const before=await draft(page);
    await button(page,'预览分镜').click();
    await expect(button(page,'成片顺序')).toHaveAttribute('aria-pressed','true');
    await button(page,'返回选题').click();
    expect(await draft(page)).toEqual(before);
  }
  const before=await draft(page);
  await button(page,'预览分镜').click();
  await button(page,'播放静帧').click();
  const range=page.getByLabel('预演进度');
  const frames=page.getByTestId('shots').getByRole('button');
  await expect.poll(async()=>Number(await range.inputValue())).toBeGreaterThan(0.2);
  await expect(frames.first()).toHaveAttribute('aria-pressed','true');
  await expect(frames.nth(1)).toHaveAttribute('aria-pressed','true',{timeout:6000});
  expect(Number(await range.inputValue())).toBeGreaterThanOrEqual(3);
  await button(page,'暂停').click();
  const paused=await range.inputValue();
  await page.waitForTimeout(240);
  expect(await range.inputValue()).toBe(paused);
  await frames.last().click();
  await range.focus();
  await page.keyboard.press('End');
  await button(page,'重新播放').click();
  await expect(frames.first()).toHaveAttribute('aria-pressed','true');
  await button(page,'暂停').click();
  await button(page,'现场拍摄顺序').click();
  await expect(range).toHaveCount(0);
  await expect(page.locator('.board-body')).not.toContainText(/成片 \d+–\d+ 秒/);
  await expect(page.locator('.board-info')).toContainText('备选');
  await page.getByRole('dialog').getByRole('button',{name:'就拍这条'}).click();
  await expect(button(page,'现场拍摄顺序')).toHaveAttribute('aria-pressed','true');
  await button(page,'返回选题').click();
  const ready=await draft(page);
  expect(ready.status).toBe('ready');
  expect(ready.version).toBe(before.version+1);
  expect(ready.confirmation).toBeNull();
  await button(page,'预览分镜').click();
  await page.keyboard.press('Escape');
  expect(await draft(page)).toEqual(ready);
});

test('M1.2 · 推荐收藏、跳过、调整、无封面与低清封面', async ({ page }) => {
  await page.route('**/v31/night.png', route=>route.abort());
  await page.route('**/v31/lesson.png', route=>route.fulfill({
    contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#82897a"/></svg>',
  }));
  await page.goto('/');
  await expect(page.locator('.pick .v-missing')).toBeVisible();
  await expect(page.locator('.alternate .sheet-6')).toBeVisible();
  await page.locator('.pick .poster-tools button').first().click();
  await page.locator('.pick .poster-tools button').last().click();
  await expect(page.locator('.pick')).toContainText('选饭盒前');
  await button(page,'撤销').click();
  await page.getByLabel('调整推荐方向').selectOption('已收藏');
  await expect(page.locator('.posters article')).toHaveCount(1);
  await page.getByLabel('调整推荐方向').selectOption('个人故事');
  await expect(page.locator('.pick')).toContainText('精致便当');
  await page.getByLabel('调整推荐方向').selectOption('');
  await button(page,'换一组').click();
  await expect(page.locator('.pick')).toContainText('一锅焖饭');
});

test('M1.2 · 作品库容纳多个待拍、已发布、12 份草稿及旧预览', async ({ page }) => {
  await idea(page);
  const d=await draft(page);
  await page.evaluate(d=>{
    const root='ks:v31-local:lunch:draft:';
    for(let i=1;i<=15;i++) {
      const id='fixture-'+i;
      const draft={...d,id,status:i<3?'ready':i===3?'previewed':'draft',content:{...d.content,promise:'草稿样本 '+i}};
      localStorage.setItem(root+id,JSON.stringify({draft,history:[],updated:i}));
    }
  },d);
  await page.goto('/');
  await expect(page.locator('.continue .projects a').first()).toContainText('待拍作品');
  await page.getByRole('link',{name:'全部作品'}).click();
  await button(page,'草稿').click();
  await expect(page.locator('.projects a')).toHaveCount(14);
  await button(page,'待拍').click();
  await expect(page.locator('.projects a')).toHaveCount(2);
  await button(page,'已发布').click();
  await expect(page.locator('.projects a')).toHaveCount(4);
  await button(page,'全部').click();
  await expect(page.locator('.projects a')).toHaveCount(20);
});

test('M1.2 · 没有反馈与个人续拍保留不同依据', async ({ page })=>{
  for(const [label,basis,kind] of [['没有反馈','none','knowledge'],['我想接着拍','personal','personal']]) {
    await page.goto('/?from=review');
    await button(page,label).click();
    await button(page,'用这个方向续拍').click();
    const d=await draft(page);
    expect(d.follow_up?.basis).toBe(basis);
    expect(d.source_refs.map(r=>r.kind)).toEqual(['publish']);
    expect(d.preview!.candidates[0].storytelling?.kind).toBe(kind);
  }
});

test('M1.2 · 长想法不改题，纯文字、助手拒绝和撤销', async ({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const raw='我平时下班路上总要绕到一家小小的旧书店。墙上有一排读者手写的便签，我想在不拍到其他人的情况下，拍一次找到一本很久以前读过的书的过程，顺便记录我为什么又愿意读纸质书了。';
  await idea(page,raw);
  const before=await draft(page);
  expect(before.raw_input).toBe(raw);
  expect(before.content.promise).toBe(raw);
  await expect(page.locator('.stage .v-missing')).toBeVisible();
  await button(page,'创作助手').click();
  await button(page,'没有支架？预览备用机位').click();
  await button(page,'取消').click();
  expect(await draft(page)).toEqual(before);
  await button(page,'创作助手').click();
  await button(page,'没有支架？预览备用机位').click();
  await button(page,'应用变化').click();
  expect((await draft(page)).constraints.support).toBe(false);
  await button(page,'撤销').click();
  expect((await draft(page)).constraints).toEqual(before.constraints);
});


test('A · 推荐理由和续拍状态随条件更新，收藏与推荐分开', async ({ page }) => {
  await page.goto('/');
  await button(page, '拍摄条件').click();
  await button(page, '10 分钟').click();
  await button(page, '保存条件').click();
  await page.reload();
  await expect(page.locator('.pick')).toContainText(short);
  await page.getByRole('button', { name: /^今日首选/ }).click();
  const item = await draft(page);
  expect(item.source_refs[0].record_id).toEqual('prep');
  await button(page, '就拍这条').click();
  await button(page, '返回选题').click();
  await button(page, '重选').click();
  await expect(page.locator('.continue')).toContainText('待拍作品');
  await expect(page.locator('.continue')).toContainText(item.content.on_set);
});

test('B · 三个推荐角度有独立的证据、取景和成本，取消引用后不再带入原话', async ({ page }) => {
  const title = '一锅焖饭，真能少洗碗吗？';
  await page.goto('/discover');
  await button(page, title).click();
  await expect(page.getByText('为什么值得借鉴')).toBeInViewport();
  await button(page, '移除评论引用').click();
  const results = [];
  for (const name of ['清洗成本','清洗计时','备菜器具清点']) {
    await button(page, name).click();
    await page.reload();
    await expect(button(page, name)).toHaveAttribute('aria-pressed','true');
    await button(page, '用这个角度').click();
    const d = await draft(page);
    expect(d.source_refs.map(r => r.kind)).toEqual(['signal']);
    expect(JSON.stringify(d)).not.toContain('能不能把水槽也拍一下');
    results.push(d);
    await button(page, '重选').click();
  }
  expect(results.map(d => d.constraints.minutes)).toEqual([45,45,10]);
  expect(new Set(results.map(d => d.content.promise)).size).toBe(3);
  expect(new Set(results.map(d => d.content.proof)).size).toBe(3);
  expect(new Set(results.map(d => d.preview!.candidates[0].storyboard![0].tile)).size).toBe(3);
  expect(results[1].content.proof).toMatch(/启动计时.*停止/);
  expect(results[1].preview!.candidates[0].result_prompt).toContain('__ 分 __ 秒');
  await button(page, '移除原作引用').click();
  await page.getByLabel('自写创作角度').fill('提前分装能少占多少台面？');
  await button(page, '用这个角度').click();
  const d = await draft(page);
  expect(d.content.promise).toContain('提前分装');
  expect(d.source_refs).toEqual([]);
});

test('B · 分时段、搜索和跨圈迁移各自保留出处', async ({ page }) => {
  await page.goto('/discover');
  await page.getByLabel('拍摄时长').selectOption('10 分钟内');
  await expect(page.locator('.brief').first()).toContainText(short);
  await expect(page.locator('.takeaway').first()).toContainText('10 分钟可拍');
  await page.getByLabel('拍摄时长').selectOption('所有时长');
  await button(page, '正在升温').click();
  await expect(page.locator('.brief').first()).toContainText('16–17 时 3 条 → 17–18 时 7 条');
  await button(page, '观众在问').click();
  await page.getByLabel('搜索灵感').fill('常用工具');
  await expect(page.locator('.brief')).toHaveCount(1);
  await expect(page.locator('.brief h2')).toContainText('小厨房抽屉怎么分区');
  await page.getByLabel('搜索灵感').clear();
  await button(page, '同行在拍').click();
  await expect(page.locator('.brief-meta').filter({ hasText:'出行' })).toHaveCount(0);
  await button(page, '跨圈灵感').click();
  await expect(page.locator('.brief').first()).toContainText('分段实测一顿饭');
  await button(page, '早高峰换乘，时间都去哪了？').click();
  await button(page, '借通勤分段法').click();
  await button(page, '用这个角度').click();
  const d = await draft(page);
  expect(d.source_refs[0].record_id).toBe('train');
  expect(d.content.proof).toContain('合盖');
  expect(d.content.promise).toContain('一锅饭');
});

test('B · 调整时长后第一镜、现场、取证、口播、观察与原题同步', async ({ page }) => {
  await page.goto('/discover/signal/one-pot');
  await button(page, '用这个角度').click();
  const before = await draft(page);
  await button(page, '10 分钟').click();
  await button(page, '应用变化').click();
  const after = await draft(page);
  const fields = ['promise','proof','first_shot','materials','opening_line','on_set','observe'] as const;
  for (const key of fields) expect(after.content[key]).not.toEqual(before.content[key]);
  expect(after.preview!.candidates[0].shots).toHaveLength(3);
  expect(after.preview!.candidates[0].scope).toBe('只拍备菜');
  expect(after.decision?.original_question).toBe(before.content.promise);
  await expect(page.locator('.studio-grid')).not.toContainText(/饭后|水槽|整顿饭/);
  await button(page, '回看完整方案').click();
  await button(page, '应用变化').click();
  expect((await draft(page)).content).toEqual(before.content);
});

test('分镜 · 同一批镜头分成片与现场两种顺序，主画面与取证同步', async ({ page }) => {
  await idea(page);
  const d = await draft(page);
  await expect(page.locator('.onset')).toContainText('空案板');
  const rect = (await page.locator('.monitor .viewfinder').boundingBox())!;
  expect(rect.height).toBeGreaterThan(200);
  expect(rect.width / rect.height).toBeCloseTo(9 / 16);
  await button(page, '预览分镜').click();
  const shots = page.getByTestId('shots').getByRole('button');
  const ids = () => shots.evaluateAll(list => list.map(b => b.getAttribute('data-shot')));
  const ordered = await ids();
  const details = page.locator('.board-info');
  await expect(details).toContainText('成片 00–03 秒');
  await expect(details).toContainText('水槽');
  await button(page, '现场拍摄顺序').click();
  const onsite = await ids();
  expect(onsite).not.toEqual(ordered);
  expect([...onsite].sort()).toEqual([...ordered].sort());
  for (let i = 0; i < onsite.length; i++) {
    const id = onsite[i];
    await shots.nth(i).click();
    const shot = d.preview!.candidates[0].storyboard!.find(s => s.id === id)!;
    expect(shot.capture_order).toBe(i+1);
    for (const field of ['action','camera','evidence','line','done'] as const) await expect(details).toContainText(shot[field]);
    await expect(page.locator('.board-preview figcaption')).toHaveText(shot.line);
  }
  await button(page, '成片顺序').click();
  await expect(details).toContainText('水槽');
  expect(d.content.result).toBeNull();
});

test('工坊 · 四种拍法改变开场、素材和动作，助手撤销不丢草稿', async ({ page }) => {
  await idea(page);
  const list = [await draft(page)];
  for (const name of ['顺序记录','同条件对比','生活化分享']) {
    await button(page, name).click();
    await expect(page.getByRole('dialog')).toContainText('开场口播');
    await button(page, '应用变化').click();
    list.push(await draft(page));
  }
  for (const key of ['materials','first_shot','opening_line'] as const) expect(new Set(list.map(d => d.content[key])).size).toBe(4);
  await button(page, '创作助手').click();
  await button(page, '撤销上次修改').click();
  expect((await draft(page)).content).toEqual(list[2].content);
});

for (const [id, title, proof, result, shortProof] of [
  ['drawer','削皮刀','移到前格','移位前挪 __ 件','一次翻找'],
  ['train','早高峰通勤','到站台分段','步行 __ 分','开门停表'],
]) {
  test('独立样例 · ' + id + ' 的验证方式与时间切换', async ({ page }) => {
    await page.goto('/discover/signal/' + id);
    await button(page, '用这个角度').click();
    const d = await draft(page);
    expect(d.content.promise).toContain(title);
    expect(d.content.proof).toContain(proof);
    expect(d.preview!.candidates[0].result_prompt).toContain(result);
    expect(JSON.stringify(d.preview)).not.toMatch(/焖饭|水槽/);
    await button(page, '10 分钟').click();
    await button(page, '应用变化').click();
    expect((await draft(page)).content.proof).toContain(shortProof);
  });
}

test('所有详情方向和拍法的镜头次序、时长、证据与文本投影保持一致', () => {
  const directions = new Set<string>();
  for (const s of signals) {
    const { options } = briefs[s.id];
    expect(options.length).toBeGreaterThanOrEqual(2);
    expect(options.length).toBeLessThanOrEqual(3);
    for (const key of options) {
      directions.add(key);
      expect(stories[key]).toBeDefined();
      for (const method of Object.keys(methods) as Constraints['method'][]) {
        for (const minutes of [10,45] as const) {
          const candidate = preview({
            entry_kind: 'signal', raw_input: s.title,
            decision: { direction: key, rationale: '', original_question: stories[key].title },
          }, { ...defaults('lunch'), minutes, method }, 1);
          const frames = framesOf(candidate);
          expect(frames.map(f => f.capture_order).sort()).toEqual(frames.map((_,i) => i+1));
          expect(frames[0].film_seconds).toBe(3);
          expect(frames.map(f => f.action)).toEqual(candidate.shots);
          expect(frames[0].action).toBe(candidate.content.first_shot);
          expect(frames.find(f => f.capture_order === 1)?.action).toBe(candidate.content.on_set);
          expect(frames.every(f => f.action && f.camera && f.evidence && f.done && f.line)).toBe(true);
          if (candidate.storytelling?.kind==='test') expect(candidate.result_prompt).toContain('__');
          else expect(candidate.result_prompt).toBe('');
          expect(candidate.content.result).toBeNull();
        }
      }
    }
  }
  expect(directions.size).toBe(Object.keys(stories).length);
});

test('取消评论并重选不会重新勾选，旧版分镜可直接打开', async ({ page }) => {
  await page.goto('/discover/signal/one-pot');
  await button(page,'用这个角度').click();
  await page.getByText(/来源与完整依据/).click();
  await button(page,'移除引用').last().click();
  await button(page,'重选').click();
  await expect(button(page,'恢复评论引用')).toBeVisible();
  await button(page,'用这个角度').click();
  expect((await draft(page)).source_refs.map(r => r.kind)).toEqual(['signal']);
  await page.evaluate(d => {
    localStorage.setItem('ks:v31-local:lunch:draft:' + d.id, JSON.stringify({ draft:d, history:[], updated:1 }));
  }, sample);
  await page.goto('/topics/' + sample.id);
  await button(page, '就拍这条').click();
  await expect(page.getByTestId('shots').getByRole('button')).toHaveCount(sample.preview.candidates[0].shots.length);
  await expect(page.locator('.board-info')).toContainText(sample.content.first_shot);
});

test('最短视口的键盘操作、窄屏角度入口和现场镜头', async ({ page }) => {
  await page.setViewportSize({ width:375, height:812 });
  await page.goto('/discover/signal/one-pot');
  await button(page,'3 个角度').click();
  await expect(button(page, '清洗成本')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(button(page,'清洗计时')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.mobile-direction')).toHaveText(/已选.*到底要多久/);
  await button(page,'用这个角度').click();
  await button(page,'就拍这条').click();
  await button(page,'现场拍摄顺序').click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.board-info')).toContainText('记录起止');
  await page.keyboard.press('Escape');
  await expect(button(page,'继续拍摄')).toBeFocused();
});

test('契约样例可读写，拒绝串号、过期版本和未知入口', () => {
  const storage = {
    getItem(key: string) { return this[key] ?? null; },
    setItem(key: string, value: string) { this[key] = value; },
  } as Storage;
  const adapter = localAdapter('lunch', storage);
  const d = sample as unknown as TopicDraft;
  expect(adapter.save(d, 0)).toEqual(d);
  expect(adapter.read(d.id)).toEqual(d);
  expect(() => adapter.save(d, 0)).toThrow();
  expect(() => adapter.save({ ...d, entry_kind: 'bad' } as unknown as TopicDraft, 1)).toThrow();
  expect(() => localAdapter('new', storage).save(d, 0)).toThrow();
  expect(adapter.confirm(d.id, 1)).toEqual(adapter.confirm(d.id, 1));
});

test('D · 手改锁定、冲突替换、预览取消、跨刷新撤销', async ({ page }) => {
  await idea(page);
  await button(page, '自己改').click();
  await page.getByLabel('选题承诺', { exact: true }).fill('整顿饭到底花多少时间？');
  await page.getByLabel('目标观众', { exact: true }).fill('晚归的同事');
  await button(page, '保存修改').click();
  await button(page, '10 分钟').click();
  await expect(button(page, '应用变化')).toBeDisabled();
  await button(page, '取消').click();
  expect((await draft(page)).constraints.minutes).toBe(45);
  await button(page, '10 分钟').click();
  await page.getByLabel('用新建议替换选题承诺').check();
  await button(page, '应用变化').click();
  await page.reload();
  await expect(page.getByRole('heading', { name: short })).toBeVisible();
  const d = await draft(page);
  expect(d.field_meta['content.audience']).toEqual({ locked: true, source: 'user' });
  expect(d.content.audience).toBe('晚归的同事');
  await button(page, '撤销').click();
  await expect(page.getByRole('heading', { name: '整顿饭到底花多少时间？' })).toBeVisible();
  await page.reload();
  await button(page, '重做').click();
  await expect(page.getByRole('heading', { name: short })).toBeVisible();
  expect((await draft(page)).content.audience).toBe('晚归的同事');
});

test('D · 助手和工坊切换同一草稿的拍法、平台与出镜限制', async ({ page }) => {
  await idea(page);
  const before = await draft(page);
  await expect(page.locator('aside[aria-label="创作助手"]')).toHaveCount(0);
  await button(page, '创作助手').click();
  await button(page, '固定助手').click();
  await page.reload();
  await expect(button(page, '固定助手')).toHaveAttribute('aria-pressed', 'true');
  await button(page, '预览同条件对比').click();
  await button(page, '应用变化').click();
  expect((await draft(page)).constraints.method).toBe('compare');
  await button(page, '拍摄条件').click();
  await button(page, '可以露脸').click();
  await button(page, 'B站').click();
  await button(page, '预览变化').click();
  await button(page, '应用变化').click();
  const after = await draft(page);
  expect(after.id).toBe(before.id);
  expect(after.content.first_shot).toContain('正面出镜');
  expect(after.content.approach).toContain('横屏');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('aside[aria-label="创作助手"]')).toHaveCount(0);
});

test('D · 收纳、通勤、表格和新题材保留原话，切换时不串题', async ({ page }) => {
  for (const raw of ['租房收纳', '通勤包里带什么', '表格去重', '阳台栽迷迭香']) {
    await idea(page, raw);
    await button(page, '10 分钟').click();
    await button(page, '应用变化').click();
    const d = await draft(page);
    expect(d.content.promise).toContain(raw);
    expect(d.raw_input).toBe(raw);
    expect(d.content.proof).toContain('第一步');
    expect(JSON.stringify(d.preview)).not.toMatch(/电饭锅|洗碗|水槽|焖饭|备菜/);
  }
});

test('A · 三条推荐，冷启动可跳过，切换账号和重置保留隔离', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main .posters article')).toHaveCount(3);
  await page.getByRole('button', { name: /^知识分享/ }).click();
  await expect(page.getByRole('heading', { name: /选饭盒之前/ })).toBeVisible();
  expect((await draft(page)).entry_kind).toBe('blank');
  const url = page.url();
  await page.getByLabel('切换示例账号').selectOption('new');
  await expect(page.getByText('你今天能拍到什么？')).toBeVisible();
  await expect(page.getByText('接着上期拍')).toHaveCount(0);
  await button(page, '跳过').click();
  await page.goto(url);
  await expect(page.getByText('当前账号没有这份草稿')).toBeVisible();
  await page.getByRole('link', { name: '回到首页' }).click();
  await page.getByRole('button', { name: /^今日首选/ }).click();
  await expect(page.getByRole('heading', { name: /抽屉收纳/ })).toBeVisible();
  await page.getByLabel('切换示例账号').selectOption('lunch');
  await page.locator('.projects a[href^="/topics/"]').first().click();
  await expect(page).toHaveURL(url);
  await page.evaluate(() => localStorage.setItem('unrelated', 'keep'));
  page.once('dialog', dialog => dialog.accept());
  await button(page, '重置示例').click();
  await expect(page.locator('#idea')).toBeVisible();
  await expect(page.locator('.projects a[href^="/topics/"]').first()).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('unrelated'))).toBe('keep');
});

test('B · 过滤、收藏、跳过与恢复、选择角度及来源定位', async ({ page }) => {
  await page.goto('/discover');
  await button(page, '已收藏').click();
  await expect(page.getByText('还没有收藏的灵感')).toBeVisible();
  await button(page, '查看推荐灵感').click();
  await button(page, '正在升温').click();
  await page.getByLabel('筛选平台').selectOption('抖音');
  await button(page, '收藏').click();
  await button(page, '跳过').click();
  await button(page, '撤销跳过').click();
  await button(page, '跳过').click();
  await button(page, '已跳过').click();
  await button(page, '恢复').click();
  await button(page, '已收藏').click();
  await button(page, '一锅焖饭，真能少洗碗吗？').click();
  await page.getByText('修改解读').click();
  await page.getByLabel('观众需求 · 我的解读').fill('希望少洗碗');
  await page.getByLabel('自写创作角度').fill('要多洗几个碗');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/discover$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, '已收藏')).toHaveAttribute('aria-pressed', 'true');
  await button(page, '一锅焖饭，真能少洗碗吗？').click();
  await expect(page.getByLabel('自写创作角度')).toHaveValue('要多洗几个碗');
  await button(page, '清洗成本').click();
  await button(page, '用这个角度').click();
  await expect(page.getByRole('heading', { name: full })).toBeVisible();
  const d = await draft(page);
  expect(d.content.need).toBe('希望少洗碗');
  expect(d.source_refs.map(s => s.kind)).toEqual(['signal', 'comment']);
  await page.getByText(/来源与完整依据/).click();
  await expect(page.getByText(/备菜时用的碗没拍进去/)).toBeVisible();
  await page.getByRole('link', { name: '回看原始出处' }).click();
  await expect(page).toHaveURL(/discover\/signal\/one-pot/);
  await button(page, '返回广场').click();
  await expect(page).toHaveURL(/\/discover$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('筛选平台')).toHaveValue('抖音');
  await expect(button(page, '取消收藏')).toBeVisible();
});

test('B · 无评论不造引语，浏览器返回恢复位置', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/discover');
  const card = button(page, '小厨房的抽屉，越收纳越难找？');
  await card.scrollIntoViewIfNeeded();
  const offset = () => page.locator('main').evaluate(el => el.scrollTop);
  const before = await offset();
  expect(before).toBeGreaterThan(100);
  await card.click();
  await expect(page.getByText(/没有可引用的评论/)).toBeVisible();
  await page.goBack();
  await expect.poll(offset).toBe(before);
  await card.click();
  await button(page, '用这个角度').click();
  await expect(button(page, '就拍这条')).toBeVisible();
  expect((await draft(page)).source_refs.map(s => s.kind)).toEqual(['signal']);
});

test('C · 粘贴链接、取消、失败重试、片段选择和原创证据', async ({ page }) => {
  await page.goto('/');
  const url = 'https://example.org/video/abc';
  await page.locator('#idea').fill(url);
  await button(page, '拆解视频').click();
  await expect(page.getByLabel('参考视频链接')).toHaveValue(url);
  await button(page, '模拟提取字幕').click();
  await button(page, '取消').click();
  await button(page, '模拟无字幕').click();
  await button(page, '重试').click();
  await page.getByRole('button', { name: /开场 · 00:00/ }).click();
  await page.getByLabel('我想拍的主题').fill('我的地铁通勤');
  await page.reload();
  await button(page, '借用所选结构').click();
  await expect(button(page, '就拍这条')).toBeVisible();
  const d = await draft(page);
  expect(d.source_refs).toHaveLength(1);
  expect(d.source_refs[0]).toMatchObject({ url, structure: 'turn', locator: '模拟字幕 · 00:12 · 转折' });
  expect(JSON.stringify(d.preview)).not.toContain('翻了三个抽屉');
  await button(page, '预览分镜').click();
  const pivot = d.preview!.candidates[0].storyboard!.findIndex(f => f.action.includes('转折'));
  expect(pivot).toBeGreaterThan(0);
  await page.getByTestId('shots').getByRole('button').nth(pivot).click();
  await expect(page.locator('.board-info')).toContainText('转折');
});

test('C · 无字幕手贴原文，移除和撤销引用', async ({ page }) => {
  await page.goto('/discover?tab=imitate');
  await button(page, '填入示例链接').click();
  await button(page, '模拟无字幕').click();
  await page.getByLabel('手动粘贴文字').fill('下雨了。于是我改了路线。');
  await button(page, '拆解文字').click();
  await page.getByLabel('我想拍的主题').fill('书桌收纳');
  await button(page, '借用所选结构').click();
  await page.getByText(/来源与完整依据/).click();
  expect((await draft(page)).source_refs[1].snapshot).toBe('于是我改了路线。');
  await button(page, '移除引用').first().click();
  expect((await draft(page)).source_refs).toHaveLength(1);
  await button(page, '撤销').click();
  expect((await draft(page)).source_refs).toHaveLength(2);
});

for (const comments of [true, false]) {
  test('E · ' + (comments ? '引用观众原话' : '只有播放量是个人假设'), async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: '从上期续拍' }).click();
    if (!comments) await button(page, '仅有播放量').click();
    await page.getByText(/查看上期实发版本/).click();
    await button(page, '用这个方向续拍').click();
    await expect(page.getByRole('heading', { name: comments ? '换厨房剪能少洗一件吗？' : '今晚只想做一锅饭', level: 1 })).toBeVisible();
    const d = await draft(page);
    expect(d.follow_up?.basis).toBe(comments ? 'comment' : 'hypothesis');
    expect(d.source_refs[0].record_id).toBe(d.follow_up?.past_publish_id);
    expect(d.source_refs.filter(r => r.kind === 'comment').map(r => r.snapshot))
      .toEqual(comments ? ['换厨房剪能少洗一件吗？'] : []);
    if (!comments) await expect(page.getByText(/自己的新假设/)).toBeVisible();
    expect(d.follow_up?.focus).toBe(comments ? 'content' : 'retention');
    await button(page, '预览分镜').click();
    if (comments) {
      await page.getByTestId('shots').getByRole('button').nth(2).click();
      await expect(page.locator('.board-info')).toContainText('同样的取景和份量');
    } else {
      await expect(page.locator('.board-info')).toContainText('开锅');
      expect(d.content.observe).toContain('留存');
    }
  });
}

test('本地读取失败可重试，未知 ID 和缺材料可修复', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('ks:v31-local:lunch:prefs', '{'));
  await page.reload();
  await expect(page.getByRole('heading', { name: '暂时无法读取本地草稿' })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('ks:v31-local:lunch:prefs'));
  await button(page, '重试').click();
  await expect(page.locator('#idea')).toBeVisible();
  await page.goto('/discover/signal/missing');
  await page.getByRole('link', { name: '返回广场' }).click();
  await expect(button(page, '为我推荐')).toBeVisible();
  await idea(page);
  await button(page, '拍摄条件').click();
  await page.getByLabel('手边的材料').fill('手机');
  await button(page, '预览变化').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('缺少电饭锅');
  await expect(button(page, '应用变化')).toBeDisabled();
  await button(page, '改成备菜问题').click();
  await button(page, '应用变化').click();
  await expect(page.getByRole('heading', { name: short })).toBeVisible();
  await expect(button(page, '就拍这条')).toBeEnabled();
});

test('主题开关、连点创建、编辑后返回及重新选题', async ({ page }) => {
  await page.goto('/');
  await button(page, '切换深色主题').click();
  await page.reload();
  await expect(button(page, '切换浅色主题')).toBeVisible();
  await page.locator('#idea').fill(original);
  await button(page, '生成选题').dblclick();
  await expect(button(page, '就拍这条')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes(':draft:')).length)).toBe(1);
  await button(page, '修改第一镜').click();
  await page.getByLabel('第一镜', { exact: true }).fill('手指着面前的三样工具。');
  await button(page, '保存修改').click();
  await button(page, '重选').click();
  await page.locator('.projects a[href^="/topics/"]').first().click();
  await expect(page.getByTestId('first')).toContainText('三样工具');
  await button(page, '预览分镜').click();
  await expect(page.locator('.board-info')).toContainText('三样工具');
});

for (const width of [1920, 1440, 1280, 390, 375]) {
  for (const theme of ['light', 'dark']) {
    test('关键页面首屏与主题 · ' + width + ' · ' + theme, async ({ page }) => {
      const height = ({ 1920: 1080, 1440: 900, 1280: 800, 390: 844, 375: 812 })[width]!;
      await page.setViewportSize({ width, height });
      await page.addInitScript(t => localStorage.setItem('ks_theme', t), theme);
      async function capture(view: string) {
        await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(theme === 'dark');
        const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('main,dialog,.v-body,.board-body,.studio-grid'))
          .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className));
        expect(overflow).toEqual([]);
        if (process.env.V31_CAPTURE === '1') {
          await page.evaluate(async () => {
            await document.fonts.ready;
            const assets = Array.from(document.querySelectorAll('.v-photo,.v-photo > span'))
              .map(el => getComputedStyle(el).backgroundImage.slice(5,-2)).filter(Boolean);
            await Promise.all(Array.from(new Set(assets)).map(src => {
              const img = new Image();
              img.src = src;
              return img.decode();
            }));
          });
          await page.mouse.move(1,1);
          await page.screenshot({ path: '../docs/v3_1/m1_2/final/' + width + '-' + theme + '-' + view + '.jpg', quality: 90, animations: 'disabled' });
        }
      }
      await page.goto('/');
      await expect(button(page, '生成选题')).toBeVisible();
      await capture('home');
      await page.getByRole('link', { name: '找热点' }).click();
      const hotspot = button(page, '一锅焖饭，真能少洗碗吗？');
      await expect(hotspot).toBeVisible();
      await capture('discover');
      await hotspot.click();
      await expect(button(page, '用这个角度')).toBeInViewport();
      await capture('detail');
      if (width < 760) {
        await page.locator('.op-pick').scrollIntoViewIfNeeded();
        await capture('angles');
      }
      await button(page, '用这个角度').click();
      await expect(page.getByRole('heading', { name: full })).toBeVisible();
      await button(page, '就拍这条').click();
      await button(page, '现场拍摄顺序').click();
      await capture('on-set');
      await button(page, '返回选题').click();
      await idea(page);
      for (const [title, view] of [[full, 'workshop'], [short, 'prep']]) {
        if (title === short) {
          await button(page, '10 分钟').click();
          await button(page, '应用变化').click();
        }
        for (const el of [page.getByRole('heading', { name: title }), page.getByTestId('proof'), page.getByTestId('first'), page.locator('.onset'), button(page, '就拍这条')]) {
          await expect(el).toBeInViewport({ ratio: 1 });
        }
        await expect(page.getByTestId('first')).toContainText(title === full ? '水槽' : '案板');
        await expect(page.getByTestId('proof')).toContainText(title === full ? '饭后' : '只跟拍备菜');
        await capture(view);
      }
      await button(page, '预览分镜').click();
      await expect(page.getByTestId('shots')).toBeVisible();
      await capture('shots');
      await button(page, '返回选题').click();
      await button(page, '重选').click();
      await expect(page.locator('#idea')).toHaveValue(original);
      await page.getByRole('button', { name: /^今日首选/ }).click();
      await expect(button(page, '就拍这条')).toBeVisible();
      await button(page, '重选').click();
      await page.getByRole('link', { name: '从上期续拍' }).click();
      await button(page, '用这个方向续拍').click();
      await expect(page.getByRole('heading', { name: '换厨房剪能少洗一件吗？', level: 1 })).toBeVisible();
      await page.goto('/discover?tab=imitate');
      await button(page, '填入示例链接').click();
      await button(page, '模拟提取字幕').click();
      await page.getByLabel('我想拍的主题').fill('自行车通勤');
      await button(page, '借用所选结构').click();
      await expect(button(page, '就拍这条')).toBeInViewport();
    });
  }
}

test('E · 自写假设只保留本人指定的实验变量', async ({ page }) => {
  await page.goto('/?from=review');
  await button(page, '仅有播放量').click();
  await page.getByLabel('自己的新假设').fill('提前分装会更快吗？');
  await page.getByLabel('这次只改').fill('分装时间');
  await button(page, '用这个方向续拍').click();
  const d = await draft(page);
  expect(d.follow_up).toMatchObject({ basis: 'hypothesis', change: '分装时间' });
  expect(d.source_refs.map(r => r.kind)).toEqual(['publish']);
  expect(d.content.promise).toBe('提前分装会更快吗？');
  await button(page, '就拍这条').click();
  await page.getByTestId('shots').getByRole('button').nth(1).click();
  await expect(page.locator('.board-info')).toContainText('分装时间');
  await expect(page.getByTestId('shots')).not.toContainText('厨房剪');
});
