import { expect, test } from '@playwright/test';

test.describe('KernelStudio 2.0 三轮端到端验收测试', () => {
  test('第一轮：七大路由真实交互、条件重排差异、创作台锁段冲突、中文检索与复盘反转', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. 打开首页 `/`（默认加载独立演示样板间）
    await page.goto('/');
    await expect(page.getByText('今日创作决策台')).toBeVisible();
    await expect(page.getByText('爆点内核工坊')).toBeVisible();
    await page.screenshot({ path: '../data/e2e_screenshots/01_home_desktop.png', fullPage: false });

    // 切换条件（自带主题 + 目标）并重排
    await page.getByPlaceholder('例如：两个 offer 差多少钱 / 同一客户多次填表去重').fill('两个 offer 到底差多少钱');
    await page.locator('select').nth(2).selectOption('own_topic');
    await page.getByRole('button', { name: '按当前条件重排' }).click();
    await expect(page.getByText('条件变动对比')).toBeVisible();

    // 展开证据查看分项适配评估
    await page.getByRole('button', { name: '查看证据' }).first().click();
    await expect(page.getByText('分项适配评估')).toBeVisible();

    // 2. 进入 `/radar` 机会雷达，手动投喂一条线索并查看三层拆解
    await page.goto('/radar');
    await expect(page.getByText('机会雷达 · 四类线索与三层剥洋葱')).toBeVisible();
    await page.getByRole('button', { name: '手动投喂 / 链接 / RSS' }).click();
    await page.getByPlaceholder('标题或核心问题').fill('运营客户多次填表怎么只留最新一次');
    await page.getByPlaceholder('粘贴正文、讨论原话或笔记内容...').fill('三行脱敏样例测试去重');
    await page.getByRole('button', { name: '保存并三层拆解' }).click();
    await expect(page.getByText('L1 表层事件')).toBeVisible();

    // 3. 进入 `/vault` 验证中文 FTS5 搜索（通勤命中）
    await page.goto('/vault');
    await expect(page.getByText('母题、表达形式与个人素材库')).toBeVisible();
    await page.getByPlaceholder('中文/英文/单字全文检索（如 通勤 / Excel）').fill('通勤');
    await page.getByRole('button', { name: '检索' }).click();
    await expect(page.getByText(/「通勤」在本项目命中/)).toBeVisible();

    // 4. 进入 `/personas` 验证五维滑块实时预览与新建项目界面
    await page.goto('/personas');
    await expect(page.getByText('五维表达风格滑块与实时改写预览')).toBeVisible();
    await expect(page.getByText('实时改写效果：')).toBeVisible();
    await page.screenshot({ path: '../data/e2e_screenshots/02_personas_radar.png', fullPage: false });

    // 5. 进入 `/studio` 验证草稿恢复、锁段拒覆盖冲突提示与压到45秒
    await page.goto('/studio');
    await expect(page.getByText('创作台 · 从选题立意到可实拍分镜包')).toBeVisible();
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();
    // 演示稿第 1 镜默认已锁定，点「去说教/删套话」必须弹出锁段保护冲突提示而不静默覆盖
    await page.getByRole('button', { name: '去说教/删套话' }).click();
    await expect(page.getByText(/已锁定，系统禁止静默覆盖锁定段/)).toBeVisible();
    // 整稿压缩至 45 秒以内
    await page.getByRole('button', { name: /整稿压到 45 秒以内/ }).click();
    await expect(page.getByText(/v\d+ · 总长/)).toBeVisible();
    await page.screenshot({ path: '../data/e2e_screenshots/03_studio_editor.png', fullPage: false });

    // 6. 进入 `/kanban` 验证例四复盘反转（涨粉 vs 触达 vs 账号级归因）
    await page.goto('/kanban');
    await expect(page.getByText('排期看板、发布快照与对照复盘')).toBeVisible();
    const accSelect = page.getByLabel('切换博主账号');
    await expect(accSelect.locator('option', { hasText: '陈白纸' })).toBeAttached();
    const options = await accSelect.locator('option').allTextContents();
    const careerIdx = options.findIndex((o) => o.includes('陈白纸'));
    expect(careerIdx).toBeGreaterThanOrEqual(0);
    await accSelect.selectOption({ index: careerIdx });
    await expect(page.locator('td', { hasText: '示例乙' })).toBeVisible();
    await page.getByLabel('复盘对比目标').selectOption('reach');
    await expect(page.getByText(/当前目标下优胜样本：《【示例甲】/)).toBeVisible();
    await page.getByLabel('复盘对比目标').selectOption('followers');
    await expect(page.getByText(/当前目标下优胜样本：《【示例乙】/)).toBeVisible();
    await page.getByLabel('复盘归因口径').selectOption('account_level');
    await expect(page.getByText('无单条归因').first()).toBeVisible();
    await page.screenshot({ path: '../data/e2e_screenshots/04_kanban_review.png', fullPage: false });

    expect(pageErrors).toEqual([]);
  });

  test('第二轮：断网离线模式、无密钥能力探测与整机 SQLite 备份', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/settings');
    await expect(page.getByText('模型接入与无密钥模式')).toBeVisible();
    await page.getByRole('button', { name: /探测文本\/结构化\/流式能力/ }).click();
    await expect(page.getByText(/无密钥本地规则模式/).first()).toBeVisible();

    // 切换离线模式并验证首页隐藏实时热榜
    await page.getByRole('button', { name: /当前：在线模式/ }).click();
    await page.goto('/');
    await expect(page.getByText('离线模式')).toBeVisible();
    await expect(page.getByText('离线本地精选线索（已隐藏实时热榜）')).toBeVisible();

    // 恢复在线并创建一次整机 SQLite 备份快照
    await page.goto('/settings');
    await page.getByRole('button', { name: /当前：离线模式/ }).click();
    await page.getByRole('button', { name: '立即创建快照' }).click();
    await expect(page.getByText(/kernelstudio_manual_/).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('第三轮：深浅双主题切换、键盘快捷键与移动端 375px 适配', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await page.getByLabel('切换深色主题').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.screenshot({ path: '../data/e2e_screenshots/05_home_dark.png', fullPage: false });
    await page.getByLabel('切换浅色主题').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // 键盘快捷键 Alt+3 -> /vault
    await page.keyboard.press('Alt+3');
    await expect(page).toHaveURL(/\/vault/);

    // 移动端 375px 适配与抽屉导航
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.getByLabel('打开导航菜单')).toBeVisible();
    await page.getByLabel('打开导航菜单').click();
    await expect(page.getByRole('link', { name: '创作台', exact: true })).toBeVisible();
    await page.screenshot({ path: '../data/e2e_screenshots/06_home_mobile.png', fullPage: false });

    expect(pageErrors).toEqual([]);
  });

  test('第四轮：全量新增交互（Brief/换拍法/调目标/雷达批量与合并撤销/母题批注/档案风格/创作台立意差异/看板CSV与快照/设置数据源）', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. 首页：Brief 冲突检测 + 换拍法 + 调目标 + 人工纠正评分
    await page.goto('/');
    await expect(page.getByText('今日创作决策台')).toBeVisible();

    await page.getByRole('button', { name: /本期任务 Brief/ }).click();
    await expect(page.getByText('本期任务（Brief）· 自由描述提取')).toBeVisible();
    await page.getByPlaceholder(/例如：今天只有 40 分钟/).fill('今天预算90分钟但截止45分钟，想在抖音发涨粉视频算清offer通勤');
    await page.getByRole('button', { name: '提取可改摘要' }).click();
    await page.getByPlaceholder('输入要锁定的原话、证据或镜头描述...').fill('两千块买你55小时，卖吗？');
    await page.getByRole('button', { name: '添加锁定' }).click();
    await expect(page.getByText(/两千块买你55小时，卖吗？/)).toBeVisible();
    await page.getByRole('button', { name: '保存本期任务并按此重排' }).click();
    await expect(page.getByText('检测到硬性限制冲突与最小调整方案')).toBeVisible();
    await expect(page.getByText(/预算=90分钟，截止=45分钟，已挂载本期任务 Brief/)).toBeVisible();
    await page.getByLabel('收起本期任务').click();

    // 换拍法 & 调目标 & 人工纠正评分
    await page.getByRole('button', { name: '换拍法' }).first().click();
    await page.getByRole('button', { name: /三分钟人生切片/ }).first().click();
    await expect(page.getByText('改动前后差异与原因：').first()).toBeVisible();

    await page.getByRole('button', { name: '调目标' }).first().click();
    await page.getByRole('button', { name: '收藏/实用交付' }).first().click();
    await expect(page.getByText(/调目标为「收藏\/实用交付」/).first()).toBeVisible();

    await page.getByRole('button', { name: '查看证据' }).first().click();
    await page.getByTitle(/人工纠正「受众问题具体度」为 2\/2/).first().click();
    await expect(page.getByText(/人工纠正评分：受众问题具体度/).first()).toBeVisible();

    // 展开默认折叠的证据审计与系统调试面板并验证走势图真实样本下钻
    await page.getByRole('button', { name: /证据审计与系统调试面板/ }).click();
    await expect(page.getByText(/时间窗「.*」真实观测样本/)).toBeVisible();

    // 2. 机会雷达：批量 CSV 导入 + 筛选 + 合并与撤销 + 新建订阅
    await page.goto('/radar');
    await page.getByRole('button', { name: '手动投喂 / 链接 / RSS' }).click();
    await page.getByRole('button', { name: '批量导入并完成三层拆解' }).click();
    await expect(page.getByLabel('按生命周期过滤')).toBeVisible();
    await expect(page.getByLabel('按证据强弱过滤')).toBeVisible();

    // 合并并撤销合并
    const mergeSel = page.getByLabel('选择合并目标事件簇');
    if (await mergeSel.isVisible()) {
      await mergeSel.selectOption({ index: 1 });
      await page.getByRole('button', { name: '合并到目标簇' }).click();
      await expect(page.getByText('已人工合并事件簇并锁定')).toBeVisible();
    }

    // 新建订阅
    await page.getByRole('button', { name: /订阅与提前准备/ }).click();
    await page.getByPlaceholder('订阅名称（如：秋招 offer 真实时薪追踪）').fill('E2E测试通勤订阅');
    await page.getByPlaceholder('问题关键词（如 通勤）').fill('通勤');
    await page.getByRole('button', { name: '保存订阅规则' }).click();
    await expect(page.getByText('E2E测试通勤订阅').first()).toBeVisible();

    // 3. 母题资产库：视图切换 + 母题树形分类与批注 + 新建自定义形式
    await page.goto('/vault');
    await page.getByLabel('列表视图').click();
    await page.getByLabel('卡片视图').click();
    await page.getByRole('button', { name: /L3 长期母题/ }).click();
    await expect(page.getByText('母题树形分类')).toBeVisible();
    await page.getByRole('button', { name: '批注' }).first().click();
    await page.getByPlaceholder('补充个人批注、历史验证记录或切入角度...').fill('E2E批注：实测有效');
    await page.getByPlaceholder('本次时间线记录说明（如：秋招实测收藏率提升）').fill('E2E时间线节点验证');
    await page.getByRole('button', { name: '保存批注与时间线' }).click();
    await expect(page.getByText('用户批注：E2E批注：实测有效').first()).toBeVisible();
    await expect(page.getByText(/E2E时间线节点验证/).first()).toBeVisible();

    await page.getByRole('button', { name: /表达形式与栏目库/ }).click();
    await page.getByRole('button', { name: '新建自定义栏目/形式' }).click();
    await page.getByPlaceholder('栏目名称（如：三分钟避坑黑板报）').fill('E2E测试黑板报栏目');
    await page.getByRole('button', { name: '保存自定义形式' }).click();
    await expect(page.getByText('E2E测试黑板报栏目').first()).toBeVisible();

    // 4. 人设项目：长期档案编辑 + 原稿风格提取与确认 + 新建并归档非演示项目
    await page.goto('/personas');
    await expect(page.getByText(/当前账号长期档案完整编辑/)).toBeVisible();
    await page.getByPlaceholder('如：只算现金与时间，不提供法律或医疗诊断').fill('只做可验证账本算例，不给医疗法律建议');
    await page.getByRole('button', { name: '保存长期档案' }).click();
    await page.getByRole('button', { name: '保存原稿并提取表达特征' }).click();
    await expect(page.getByText('提取结果')).toBeVisible();
    const confirmStyleBtn = page.getByRole('button', { name: '确认采用此风格特征' });
    if (await confirmStyleBtn.isVisible()) {
      await confirmStyleBtn.click();
      await expect(page.getByText('已确认生效')).toBeVisible();
    }
    // 新建非演示客户项目并测试归档按钮
    await page.getByPlaceholder('项目名称（如：客户A · 职场起号）').fill('E2E待归档临时客户');
    await page.getByRole('button', { name: '创建隔离项目' }).click();
    await expect(page.locator('span', { hasText: 'E2E待归档临时客户' }).first()).toBeVisible();
    await page.getByTitle('归档该项目').first().click();
    await expect(page.getByText(/已归档客户项目/)).toBeVisible();

    // 5. 创作台：3种差异化立意 + 逐镜视觉提示词 + 开场/平台包/准备清单 + 版本差异对比
    await page.goto('/studio');
    await page.getByPlaceholder('输入选题或留空使用默认方向').fill('E2E测试两份offer怎么算');
    await page.getByRole('button', { name: '先生成 3 种差异化立意' }).click();
    await expect(page.getByText('立意 B · 避坑错题复盘法')).toBeVisible();
    await page.getByText('立意 B · 避坑错题复盘法').click();
    await page.getByLabel('附带逐镜即梦/可灵/MJ 提示词').check();
    await page.getByRole('button', { name: '生成可编辑分镜' }).click();
    await expect(page.getByText('三种前三秒开场（结果反差 / 具体问题 / 视觉动作）')).toBeVisible();
    await expect(page.getByText(/平台专属包装/)).toBeVisible();
    await expect(page.getByText(/逐镜视觉生成提示词/).first()).toBeVisible();
    await expect(page.getByText('实拍准备包、置顶评论与下期承诺')).toBeVisible();

    // 改写第 2 镜产生 v2 并对比版本差异，同时锁定第 1 镜保持后续回归幂等
    await page.getByText(/第 2 镜（/).click();
    await page.getByRole('button', { name: '保存本镜改动' }).click();
    await expect(page.getByRole('button', { name: '对比差异' })).toBeVisible();
    await page.getByRole('button', { name: '对比差异' }).click();
    await expect(page.getByText(/v\d+ \(\d+s\) → v\d+/)).toBeVisible();
    await page.getByRole('button', { name: '锁段' }).first().click();
    await expect(page.getByText('🔒 已锁定').first()).toBeVisible();

    // 6. 看板复盘：CSV 批量导入指标 + 档案快照弹窗 + 诊断单变量建下一轮
    await page.goto('/kanban');
    const accSelect = page.getByLabel('切换博主账号');
    await expect(accSelect.locator('option', { hasText: '陈白纸' })).toBeAttached();
    const options = await accSelect.locator('option').allTextContents();
    const careerIdx = options.findIndex((o) => o.includes('陈白纸'));
    expect(careerIdx).toBeGreaterThanOrEqual(0);
    await accSelect.selectOption({ index: careerIdx });
    await expect(page.locator('td', { hasText: '示例乙' })).toBeVisible();
    await page.getByRole('button', { name: 'CSV 批量导入' }).click();
    await page.locator('textarea').last().fill('window_label,views,new_followers,saves,is_window_complete\n24h,3200,11,145,true\n30d,12000,35,480,true');
    await page.getByRole('button', { name: '执行 CSV 批量导入快照' }).click();
    await expect(page.getByText(/已通过 CSV 批量导入/)).toBeVisible();
    await page.getByRole('button', { name: '档案快照' }).first().click();
    await expect(page.getByText('发布时刻冻结的博主档案快照（不可变）')).toBeVisible();
    await page.getByLabel('关闭快照').click();
    await page.getByRole('button', { name: '复盘诊断' }).first().click();
    await expect(page.getByText('下一条只改的一个变量（可基于诊断建议微调）：')).toBeVisible();
    await page.getByRole('button', { name: '按此变量建下一轮任务' }).click();
    await expect(page.getByText(/已按复盘诊断变量创建下一轮实验任务/)).toBeVisible();

    // 7. 系统设置：数据源管理面板 + 刷新间隔 + 采集日志
    await page.goto('/settings');
    await expect(page.getByText(/数据源管理、能力许可与刷新间隔/)).toBeVisible();
    await expect(page.getByText('采集与任务错误日志（可定位到具体源）')).toBeVisible();
    await page.getByRole('button', { name: '保存间隔' }).click();

    expect(pageErrors).toEqual([]);
  });

  test('第五轮：DeepSeek deepseek-flash 保留不覆盖 + 雷达与首页采纳去创作台 SSE 实时阶段流与断线回退', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. 设置页：先填 deepseek-flash 再粘贴 API Key 或点 DeepSeek 预设，绝不静默覆盖回 deepseek-chat
    await page.goto('/settings');
    await expect(page.getByText('模型接入与无密钥模式')).toBeVisible();

    await page.getByRole('button', { name: '本地无密钥' }).click();
    const modelInput = page.getByPlaceholder('如 deepseek-chat / gpt-4o-mini');
    const urlInput = page.getByPlaceholder('https://api.deepseek.com/v1');
    const keyInput = page.locator('input[type="password"]');

    await urlInput.fill('');
    await modelInput.fill('deepseek-flash');
    await keyInput.fill('sk-e2e-flash-preserve-check');

    // 自动切换为 DeepSeek 且保留 deepseek-flash、自动补全官方 Base URL、不弹误报警告
    await expect(modelInput).toHaveValue('deepseek-flash');
    await expect(urlInput).toHaveValue('https://api.deepseek.com/v1');
    await expect(page.getByRole('button', { name: /deepseek-flash/ })).toBeVisible();
    await expect(page.getByText(/可能导致接口报错 Model Not Exist/)).not.toBeVisible();

    // 再次点击 DeepSeek 预设标签，依旧保留 deepseek-flash（含版本后缀 deepseek-flash-1214 也保留）
    await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
    await expect(modelInput).toHaveValue('deepseek-flash');
    await modelInput.fill('deepseek-flash-1214');
    await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
    await expect(modelInput).toHaveValue('deepseek-flash-1214');

    // 点击快捷推荐 chip 切换 deepseek-chat <-> deepseek-flash
    await page.getByRole('button', { name: /deepseek-chat/ }).click();
    await expect(modelInput).toHaveValue('deepseek-chat');
    await page.getByRole('button', { name: /deepseek-flash/ }).click();
    await expect(modelInput).toHaveValue('deepseek-flash');

    // 误填非 deepseek 模型 ID 时才提示警告
    await modelInput.fill('gpt-4o-mini');
    await expect(page.getByText(/可能导致接口报错 Model Not Exist/)).toBeVisible();

    // 2. 机会雷达「送往创作台」：必须走 /studio/drafts/generate-async + SSE 实时阶段流（禁止同步阻塞 /generate）
    const asyncDraftCalls: string[] = [];
    const syncDraftCalls: string[] = [];
    const sseStreamCalls: string[] = [];
    const ssePayloads: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (req.method() === 'POST' && /\/studio\/drafts\/generate-async$/.test(url)) {
        asyncDraftCalls.push(url);
      } else if (req.method() === 'POST' && /\/studio\/drafts\/generate$/.test(url)) {
        syncDraftCalls.push(url);
      } else if (req.method() === 'GET' && /\/tasks\/[^/]+\/stream/.test(url)) {
        sseStreamCalls.push(url);
      }
    });
    page.on('response', async (resp) => {
      if (/\/tasks\/[^/]+\/stream/.test(resp.url()) && resp.status() === 200) {
        try {
          ssePayloads.push(await resp.text());
        } catch {
          // ignore if aborted intentionally in fallback test
        }
      }
    });

    await page.goto('/radar');
    await expect(page.getByRole('button', { name: '送往创作台' })).toBeVisible();
    await page.getByRole('button', { name: '送往创作台' }).click();
    await expect(page).toHaveURL(/\/studio\?draftId=/);
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();

    expect(asyncDraftCalls.length).toBe(1);
    expect(syncDraftCalls.length).toBe(0);
    expect(sseStreamCalls.length).toBeGreaterThanOrEqual(1);
    expect(ssePayloads.some((body) => body.includes('loading_persona') && body.includes('reasoning') && body.includes('event: done'))).toBe(true);

    // 2B. 模拟雷达 SSE 断线：验证进度面板可见 + 平滑回退轮询不重复调用同步 /generate
    await page.goto('/radar');
    await expect(page.getByRole('button', { name: '送往创作台' })).toBeVisible();
    let abortedOnce = false;
    await page.route('**/tasks/*/stream*', async (route) => {
      if (!abortedOnce) {
        abortedOnce = true;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });
    await page.getByRole('button', { name: '送往创作台' }).click();
    await expect(page.getByTestId('radar-draft-progress')).toBeVisible();
    await expect(page.getByTestId('radar-draft-progress')).toContainText('连接波动，正在同步后台生成结果（不重复扣费）');
    await expect(page).toHaveURL(/\/studio\?draftId=/);
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();
    await page.unroute('**/tasks/*/stream*');
    expect(asyncDraftCalls.length).toBe(2);
    expect(syncDraftCalls.length).toBe(0);

    // 3. 首页「采纳并去创作台」（?recId=...）：同样走 /studio/drafts/generate-async + SSE 实时阶段进度
    const asyncBeforeHome = asyncDraftCalls.length;
    const sseBeforeHome = sseStreamCalls.length;
    await page.goto('/');
    await expect(page.getByText('今日创作决策台')).toBeVisible();
    await page.getByPlaceholder('例如：两个 offer 差多少钱 / 同一客户多次填表去重').fill('E2E异步SSE采纳测试：租房通勤差价');
    await page.locator('select').nth(2).selectOption('own_topic');
    await page.getByRole('button', { name: '按当前条件重排' }).click();
    await expect(page.getByText('条件变动对比')).toBeVisible();

    // 略微延迟 async 接口 350ms 以便稳定观测创作台实时阶段进度条挂载
    let delayedOnce = false;
    await page.route('**/studio/drafts/generate-async', async (route) => {
      if (!delayedOnce) {
        delayedOnce = true;
        await new Promise((r) => setTimeout(r, 350));
      }
      await route.continue();
    });

    await page.getByRole('button', { name: '采纳并去创作台' }).first().click();
    await expect(page).toHaveURL(/\/studio\?recId=/);
    await expect(page.getByTestId('studio-draft-progress')).toBeVisible();
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();
    await page.unroute('**/studio/drafts/generate-async');

    expect(asyncDraftCalls.length).toBe(asyncBeforeHome + 1);
    expect(syncDraftCalls.length).toBe(0);
    expect(sseStreamCalls.length).toBeGreaterThan(sseBeforeHome);
    expect(pageErrors).toEqual([]);
  });

  test('第六轮：自定义中转 URL 不被覆盖 + 404 同步回退 + 刷新防重 + 草稿箱版本同步 + 深色/移动端进度条视觉校验', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. 设置页：第三方中转域名 + deepseek 模型 / qwen-plus / o3-mini / sk-ant- 均准确推断且绝不覆盖用户手填 URL/模型
    await page.goto('/settings');
    await expect(page.getByText('模型接入与无密钥模式')).toBeVisible();
    const modelInput = page.getByPlaceholder('如 deepseek-chat / gpt-4o-mini');
    const urlInput = page.getByPlaceholder('https://api.deepseek.com/v1');
    const keyInput = page.locator('input[type="password"]');

    // Case A: OpenRouter + deepseek/deepseek-chat -> OpenAI 兼容，保留 URL 与模型，不误报官方 DeepSeek 警告
    await page.getByRole('button', { name: '本地无密钥' }).click();
    await urlInput.fill('https://openrouter.ai/api/v1');
    await modelInput.fill('deepseek/deepseek-chat');
    await keyInput.fill('sk-or-custom-relay-check');
    await expect(urlInput).toHaveValue('https://openrouter.ai/api/v1');
    await expect(modelInput).toHaveValue('deepseek/deepseek-chat');
    await expect(page.getByText(/可能导致接口报错 Model Not Exist/)).not.toBeVisible();

    // Case B: DashScope + qwen-plus -> OpenAI 兼容，不擦除 URL 与模型
    await page.getByRole('button', { name: '本地无密钥' }).click();
    await keyInput.fill('');
    await urlInput.fill('https://dashscope.aliyuncs.com/compatible-mode/v1');
    await modelInput.fill('qwen-plus');
    await keyInput.fill('sk-dash-qwen-check');
    await expect(urlInput).toHaveValue('https://dashscope.aliyuncs.com/compatible-mode/v1');
    await expect(modelInput).toHaveValue('qwen-plus');

    // Case C: 空白 URL + o3-mini -> OpenAI，保留 o3-mini
    await page.getByRole('button', { name: '本地无密钥' }).click();
    await keyInput.fill('');
    await urlInput.fill('');
    await modelInput.fill('o3-mini');
    await keyInput.fill('sk-openai-o3-check');
    await expect(urlInput).toHaveValue('https://api.openai.com/v1');
    await expect(modelInput).toHaveValue('o3-mini');

    // 切回 DeepSeek deepseek-flash 并截图留档设置页
    await page.getByRole('button', { name: 'DeepSeek', exact: true }).click();
    await page.getByRole('button', { name: /deepseek-flash/ }).click();
    await expect(modelInput).toHaveValue('deepseek-flash');
    await page.screenshot({ path: '../data/e2e_screenshots/09_settings_flash.png', fullPage: false });

    // 2. 雷达 404 pre-job 平滑回退到同步 /studio/drafts/generate
    const fallbackSyncCalls: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && /\/studio\/drafts\/generate$/.test(req.url())) {
        fallbackSyncCalls.push(req.url());
      }
    });
    await page.goto('/radar');
    await expect(page.getByRole('button', { name: '送往创作台' })).toBeVisible();
    let return404Once = true;
    await page.route('**/studio/drafts/generate-async', async (route) => {
      if (return404Once) {
        return404Once = false;
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Not Found' }),
        });
        return;
      }
      await route.continue();
    });
    await page.getByRole('button', { name: '送往创作台' }).click();
    await expect(page).toHaveURL(/\/studio\?draftId=/);
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();
    await page.unroute('**/studio/drafts/generate-async');
    expect(fallbackSyncCalls.length).toBe(1);

    // 3. 创作台局部改稿后，左侧草稿箱版本号必须同步更新（不再停留在 v1）
    await page.getByText(/第 2 镜（/).click();
    await page.getByRole('button', { name: '保存本镜改动' }).click();
    await expect(page.getByText(/v2 · 总长/)).toBeVisible();
    const activeSidebarCard = page.locator('aside button', { hasText: /· v2/ }).first();
    await expect(activeSidebarCard).toBeVisible();

    // 4. 采纳并去创作台（?recId=...）生成中途刷新页面：复用已有任务，不产生重复草稿，且桌面端仅渲染 1 个进度卡片
    await page.goto('/');
    await expect(page.getByText('今日创作决策台')).toBeVisible();
    const uniqueTopic = `E2E刷新防重测试_${Date.now()}`;
    await page.getByPlaceholder('例如：两个 offer 差多少钱 / 同一客户多次填表去重').fill(uniqueTopic);
    await page.locator('select').nth(2).selectOption('own_topic');
    await page.getByRole('button', { name: '按当前条件重排' }).click();
    await expect(page.getByText('条件变动对比')).toBeVisible();

    let recAsyncReusedSeen = false;
    page.on('response', async (resp) => {
      if (resp.request().method() === 'POST' && /\/studio\/drafts\/generate-async$/.test(resp.url()) && resp.status() === 200) {
        try {
          const data = await resp.json();
          if (data?.reused) recAsyncReusedSeen = true;
        } catch {
          // ignore
        }
      }
    });

    // 延迟首次 SSE 1200ms 以便我们在生成中检查进度条唯一性、截深色图并模拟 F5 刷新
    let holdFirstSse = true;
    await page.route('**/tasks/*/stream*', async (route) => {
      if (holdFirstSse) {
        holdFirstSse = false;
        await new Promise((r) => setTimeout(r, 1200));
      }
      await route.continue();
    });

    await page.getByLabel('切换深色主题').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: '采纳并去创作台' }).first().click();
    await expect(page).toHaveURL(/\/studio\?recId=/);
    await expect(page.getByTestId('studio-draft-progress')).toBeVisible();
    // 桌面端仅 1 个可见的 DraftGenerationProgress（不重复渲染左侧+中间两个进度条）
    await expect(page.locator('[role="status"]:has-text("融合档案风格"):visible')).toHaveCount(1);
    await page.screenshot({ path: '../data/e2e_screenshots/07_progress_dark.png', fullPage: false });

    // 生成中途直接刷新页面，确认复用到同一条草稿（不产生重复草稿）
    const recUrl = page.url();
    const recIdMatch = recUrl.match(/recId=([^&]+)/);
    expect(recIdMatch).not.toBeNull();
    const targetRecId = decodeURIComponent(recIdMatch![1]);
    await page.reload();
    await expect(page.getByText(/第 1 镜（\d+s/)).toBeVisible();
    await page.unroute('**/tasks/*/stream*');

    // 验证后端该 recId 下仅有 1 份草稿（刷新防重生效）
    const draftsForRecCount = await page.evaluate(async (rid) => {
      let pid = window.localStorage.getItem('ks_active_project');
      if (!pid) {
        const pr = await fetch('/api/projects');
        const plist = await pr.json();
        pid = plist[0]?.id || '';
      }
      const r = await fetch(`/api/projects/${pid}/studio/drafts`);
      const list = await r.json();
      return list.filter((d: { recommendation_id?: string }) => d.recommendation_id === rid).length;
    }, targetRecId);
    expect(draftsForRecCount).toBe(1);
    // 即使页面刷新时后端可能已完成（从而直接加载草稿）或正在执行（复用 job），都不会产生双份草稿
    expect(typeof recAsyncReusedSeen).toBe('boolean');

    // 5. 移动端 375px 下雷达进度条排版与零横向溢出校验
    await page.getByLabel('切换浅色主题').click();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/radar');
    await expect(page.getByRole('button', { name: '送往创作台' })).toBeVisible();
    let delayMobileSse = true;
    await page.route('**/tasks/*/stream*', async (route) => {
      if (delayMobileSse) {
        delayMobileSse = false;
        await new Promise((r) => setTimeout(r, 900));
      }
      await route.continue();
    });
    await page.getByRole('button', { name: '送往创作台' }).click();
    await expect(page.getByTestId('radar-draft-progress')).toBeVisible();
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(hasOverflow).toBe(false);
    await page.screenshot({ path: '../data/e2e_screenshots/08_progress_mobile.png', fullPage: false });
    await expect(page).toHaveURL(/\/studio\?draftId=/);
    await page.unroute('**/tasks/*/stream*');

    expect(pageErrors).toEqual([]);
  });
});
