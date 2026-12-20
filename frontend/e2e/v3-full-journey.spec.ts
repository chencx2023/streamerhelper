import { expect, test } from '@playwright/test';

test.describe('KernelStudio V3 全链路真实验收：热点 + B站提文案拆骨架 + DeepSeek套壳画布 + 违禁词/提词器 + 发布日历4层推流复盘', () => {
  test.setTimeout(240_000);

  test('完整创作者真实旅程闭环与双主题截图核验', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });

    await page.addInitScript(() => {
      window.localStorage.setItem('ks_v3_onboarding_done', '1');
      window.localStorage.setItem('ks_v3_onboarded', '1');
      window.localStorage.setItem('ks_theme', 'light');
      window.localStorage.setItem('ks_active_platform', 'douyin');
    });

    // -----------------------------------------------------------------------
    // 1. 创作首页：看低粉爆款热点 + 右侧和真实 DeepSeek 聊清模糊想法
    // -----------------------------------------------------------------------
    await page.goto('/');
    await expect(page.getByText('把脑子里的模糊想法，聊成能拍的爆款')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('创作热点')).toBeVisible({ timeout: 15_000 });

    // Filter low-follower breakout hotspots
    const lowHitBtn = page.getByRole('button', { name: /素人\/低粉爆款/ });
    await lowHitBtn.click();
    await page.waitForTimeout(400);

    // Send a vague idea in the Prompt-First composer to real DeepSeek (idea-clarifier)
    const homeTextarea = page.locator('form textarea').first();
    const homeSendBtn = page.getByRole('button', { name: '发送给 AI 助手' });
    await homeTextarea.fill('我想拍一条讲普通人下班后省钱做饭的短视频，但不知道开头怎么拍才不无聊，先问我1到2个问题帮我聚焦。');
    await expect(homeSendBtn).toBeEnabled({ timeout: 10_000 });
    await homeSendBtn.click();

    const copilot = page.getByLabel('右侧 AI 副驾驶');
    await expect(copilot).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('停止回复')).toBeVisible({ timeout: 15_000 }).catch(() => {});
    await expect(page.getByLabel('停止回复')).toBeHidden({ timeout: 75_000 });
    await expect(copilot).toContainText(/？|\?|角度|人群|场景|开头/, { timeout: 10_000 });

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_01_home_idea_chat.png',
      fullPage: false,
    });

    // -----------------------------------------------------------------------
    // 2. 爆款复刻工作台：粘贴真实 B 站视频链接 → 一键提文案 + 拆骨架 + 换血套壳进画布
    // -----------------------------------------------------------------------
    // Pick a real live Bilibili video link from current API (fallback to verified popular BV)
    const liveBiliUrl = await page.evaluate(async () => {
      try {
        const projs = await (await fetch('/api/projects')).json();
        const pid = projs?.[0]?.id;
        if (pid) {
          const sigs = await (
            await fetch(`/api/projects/${pid}/radar/signals?platform=${encodeURIComponent('B站')}&limit=10`)
          ).json();
          const hit = (sigs || []).find(
            (s: { canonical_url?: string }) =>
              s.canonical_url && /bilibili\.com\/video\/BV[0-9A-Za-z]{10}/.test(s.canonical_url)
          );
          if (hit?.canonical_url) return hit.canonical_url as string;
        }
      } catch {
        // fallback below
      }
      return 'https://www.bilibili.com/video/BV1WGUpzVEkW';
    });

    await page.goto('/discover?tab=imitate');
    await expect(page.getByTestId('video-imitation-workbench')).toBeVisible({ timeout: 15_000 });

    const urlInput = page.getByTestId('video-extract-url-input');
    const extractBtn = page.getByTestId('video-extract-submit-btn');
    await urlInput.fill(liveBiliUrl);
    await expect(extractBtn).toBeEnabled({ timeout: 10_000 });
    await extractBtn.click();

    // Wait for real Bilibili extraction to finish completely + render 4-stage viral skeleton breakdown
    await expect(extractBtn).toContainText('一键提文案 & 拆骨架', { timeout: 30_000 });
    const detailCard = page.getByTestId('video-reference-detail');
    await expect(detailCard).toBeVisible({ timeout: 30_000 });
    await expect(detailCard).toContainText('0~3 秒黄金钩子', { timeout: 25_000 });
    await expect(detailCard).toContainText('情绪 / 痛点拉扯段');
    await expect(detailCard).toContainText('核心干货 / 反转点');
    await expect(detailCard).toContainText('结尾互动钩子');
    await expect(detailCard).toContainText('镜头景别切换节奏');
    await expect(detailCard).toContainText('口播语气特征');

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_02_video_skeleton.png',
      fullPage: false,
    });

    // Check pure copyable transcript tab
    await page.getByTestId('video-detail-tab-transcript').click();
    await expect(page.getByTestId('pure-transcript-box')).toBeVisible();
    await expect(page.getByTestId('copy-transcript-btn')).toBeVisible();

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_03_video_transcript.png',
      fullPage: false,
    });

    // Switch to 换血不换骨 tab -> enter own theme -> send to canvas & AI reconstruct!
    await page.getByTestId('video-detail-tab-reconstruct').click();
    await page.getByTestId('reconstruct-topic-input').fill('程序员下班 30 分钟极简省钱做饭实测');
    await page.getByTestId('reconstruct-in-canvas-btn').click();

    // -----------------------------------------------------------------------
    // 3. 自由画布：验证对标节点连线 + DeepSeek 生成原创分镜 + 资产库对标库 + 违禁词扫雷 + 提词器 + 加入发布计划
    // -----------------------------------------------------------------------
    await expect(page).toHaveURL(/\/canvas\?id=/, { timeout: 25_000 });

    const sourceNode = page.locator('[data-testid^="canvas-node-source-"]').first();
    const strategyNode = page.locator('[data-testid^="canvas-node-strategy-"]').first();
    const shotNodes = page.locator('[data-testid^="canvas-node-shot-"]');

    await expect(sourceNode).toBeVisible({ timeout: 20_000 });
    await expect(strategyNode).toBeVisible({ timeout: 95_000 });
    await expect(shotNodes.nth(3)).toBeVisible({ timeout: 95_000 });
    await expect(page.getByLabel('停止回复')).toBeHidden({ timeout: 60_000 });

    await page.getByTestId('canvas-auto-layout').click();
    await page.waitForTimeout(500);
    await page.getByTestId('canvas-fit-view').click();
    await page.waitForTimeout(400);

    // Verify left asset drawer -> 对标库 tab contains our extracted video
    await page.getByTestId('toggle-asset-drawer').click();
    const drawer = page.getByTestId('project-asset-drawer');
    await expect(drawer).toBeVisible();
    await page.getByTestId('asset-drawer-tab-benchmarks').click();
    await expect(drawer.locator('[data-testid^="asset-drawer-vref-"]').first()).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('toggle-asset-drawer').click();

    // Switch platform strategy pills on canvas
    await strategyNode.getByRole('button', { name: '小红书', exact: true }).click();
    await expect(strategyNode).toContainText('干货收藏率', { timeout: 8_000 });
    await strategyNode.getByRole('button', { name: '抖音', exact: true }).click();
    await expect(strategyNode).toContainText('完播率', { timeout: 8_000 });

    // Inject a prohibited word into Shot 1 -> test compliance scanner & one-click replace
    const shot1 = shotNodes.first();
    await shot1.dblclick();
    const spokenArea = shot1.locator('textarea');
    await expect(spokenArea).toBeVisible({ timeout: 6_000 });
    const origSpoken = await spokenArea.inputValue();
    await spokenArea.fill(`${origSpoken} 全网最低价，绝对有效！`);
    await shot1.getByRole('button', { name: /保存/ }).click();
    await page.waitForTimeout(400);

    await page.getByTestId('canvas-compliance-btn').click();
    const compPop = page.getByTestId('compliance-popover');
    await expect(compPop).toBeVisible({ timeout: 10_000 });
    await expect(compPop).toContainText('全网最低');
    await compPop.getByRole('button', { name: /全部一键替换/ }).click();
    await expect(compPop).toContainText('全画布合规通过', { timeout: 10_000 });
    await compPop.getByLabel('关闭扫雷面板').click();

    // Dark theme screenshot of reconstructed storyboard canvas
    await page.getByLabel('切换深色主题').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_04_canvas_reconstructed_dark.png',
      fullPage: false,
    });
    await page.getByLabel('切换浅色主题').click();

    // Teleprompter preview
    await page.getByTestId('canvas-teleprompter-btn').click();
    const prompter = page.getByTestId('teleprompter-modal');
    await expect(prompter).toBeVisible({ timeout: 8_000 });
    await prompter.getByRole('button', { name: /退出提词器/ }).click();
    await expect(prompter).toBeHidden();

    // One-click Add to Release Calendar from Canvas!
    await page.getByTestId('canvas-add-calendar-btn').click();
    await expect(page.getByTestId('canvas-schedule-popover')).toBeVisible();
    await page.getByTestId('canvas-confirm-calendar-btn').click();
    await page.waitForTimeout(600);

    // -----------------------------------------------------------------------
    // 4. 发布日历 & 4 层阶梯推流漏斗复盘 (/calendar)
    // -----------------------------------------------------------------------
    await page.goto('/calendar');
    await expect(page.getByText('发布日历 & 推流复盘')).toBeVisible({ timeout: 15_000 });

    const readyCol = page.getByTestId('calendar-col-ready');
    await expect(readyCol).toContainText('程序员下班', { timeout: 10_000 });

    // Verify Monthly Calendar Grid view & screenshot
    await page.getByTestId('calendar-view-month').click();
    await expect(page.getByTestId('calendar-month-grid')).toBeVisible();
    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_05_calendar_month.png',
      fullPage: false,
    });

    // Back to 3-state board -> open review drawer on our newly scheduled work
    await page.getByTestId('calendar-view-board').click();
    const targetCard = readyCol.locator('[data-testid^="calendar-card-"]', { hasText: '程序员下班' }).first();
    await targetCard.getByRole('button', { name: /详情 \/ 填数据|推流复盘/ }).click();

    const reviewModal = page.getByTestId('calendar-review-modal');
    await expect(reviewModal).toBeVisible();

    // Fill 4 simple funnel metrics (low completion rate -> Layer 2 bottleneck)
    await page.getByTestId('metric-input-views').fill('2600');
    await page.getByTestId('metric-input-completion').fill('17.5');
    await page.getByTestId('metric-input-likes').fill('110');
    await page.getByTestId('metric-input-comments').fill('16');
    await page.getByTestId('metric-input-followers').fill('8');
    await page.getByTestId('metric-input-saves').fill('35');
    await page.getByTestId('save-metrics-diagnose-btn').click();

    const funnelCard = page.getByTestId('funnel-diagnosis-card');
    await expect(funnelCard).toBeVisible({ timeout: 10_000 });
    await expect(funnelCard).toContainText('曝光点击');
    await expect(funnelCard).toContainText('前3秒完播');
    await expect(funnelCard).toContainText('情绪互动');
    await expect(funnelCard).toContainText('转粉留存');
    await expect(funnelCard).toContainText('最大卡点在第 2 层');

    // Ask real DeepSeek AI to diagnose the 4-layer step-push funnel!
    await page.getByTestId('calendar-ask-ai-diagnose-btn').click();
    await expect(copilot).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('停止回复')).toBeVisible({ timeout: 15_000 }).catch(() => {});
    await expect(page.getByLabel('停止回复')).toBeHidden({ timeout: 75_000 });
    await expect(copilot).toContainText(/完播|前3秒|漏斗|卡/, { timeout: 10_000 });

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_06_calendar_funnel_ai.png',
      fullPage: false,
    });

    // One-click turn optimization direction into a brand-new Canvas starting point!
    await page.getByTestId('calendar-create-next-canvas-btn').click();
    await expect(page).toHaveURL(/\/canvas\?id=/, { timeout: 20_000 });
    await expect(page.locator('[data-testid^="canvas-node-source-"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-testid^="canvas-node-strategy-"]').first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_full_07_next_canvas_from_review.png',
      fullPage: false,
    });

    expect(pageErrors).toEqual([]);
  });
});
