import { expect, test } from '@playwright/test';

test.describe('KernelStudio V3 子对话 3：自由缩放节点画布 + 违禁词扫雷 + 开拍提词器端到端实测', () => {
  test.setTimeout(180_000);

  test('完整真实链路：灵感广场直接开拍 → DeepSeek 生成抖音分镜 → 选中第2镜改口播与分支 → 资产库删后拖回 → 违禁词高亮替换 → 全屏提词器 → 双主题与移动端截图', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });

    // Dismiss onboarding modal if fresh localStorage
    await page.addInitScript(() => {
      window.localStorage.setItem('ks_v3_onboarded', '1');
      window.localStorage.setItem('ks_theme', 'light');
      window.localStorage.setItem('ks_active_platform', 'douyin');
    });

    // 1. 从灵感广场选一条真实热点 → 点「直接开拍进画布」
    await page.goto('/discover');
    await expect(page.getByText('灵感与爆款广场')).toBeVisible({ timeout: 15_000 });

    // Wait for real hotspot cards to load
    const firstCard = page.locator('article').first();
    await expect(firstCard).toBeVisible({ timeout: 20_000 });
    await firstCard.click();

    const modalDialog = page.getByRole('dialog');
    await expect(modalDialog).toBeVisible();
    await modalDialog.getByRole('button', { name: /直接开拍进画布/ }).click();

    // 2. 自动进入 /canvas?id=... 且右侧 AI 用真实 DeepSeek 生成抖音分镜节点（实时 SSE 更新）
    await expect(page).toHaveURL(/\/canvas\?id=/, { timeout: 20_000 });
    await expect(page.getByLabel('右侧 AI 副驾驶')).toBeVisible({ timeout: 10_000 });

    // Wait for real DeepSeek to call canvas_create_storyboard and SSE to render strategy + >= 4 shots
    const strategyNode = page.locator('[data-testid^="canvas-node-strategy-"]').first();
    const shotNodes = page.locator('[data-testid^="canvas-node-shot-"]');
    await expect(strategyNode).toBeVisible({ timeout: 95_000 });
    await expect(shotNodes.nth(3)).toBeVisible({ timeout: 95_000 });

    // Wait for AI streaming to settle
    await expect(page.getByLabel('停止回复')).toBeHidden({ timeout: 60_000 });

    // Test One-Click Auto Layout & Fit View & Mouse Wheel Zoom
    await page.getByTestId('canvas-auto-layout').click();
    await page.waitForTimeout(500);
    await page.getByTestId('canvas-fit-view').click();
    await page.waitForTimeout(500);

    // Wheel zoom test on React Flow pane
    const rfPane = page.locator('.react-flow__pane');
    const box = await rfPane.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.wheel(0, -160);
      await page.waitForTimeout(250);
      await page.getByTestId('canvas-fit-view').click();
      await page.waitForTimeout(400);
    }

    // Light theme full-canvas screenshot
    await page.screenshot({
      path: '../data/e2e_screenshots/v3_canvas_01_light_storyboard.png',
      fullPage: false,
    });

    // 3. 测试平台策略节点一键切换：抖音 → 小红书 → B站 → 抖音
    await strategyNode.getByRole('button', { name: '小红书', exact: true }).click();
    await expect(strategyNode).toContainText('干货收藏率', { timeout: 8_000 });
    await strategyNode.getByRole('button', { name: 'B站', exact: true }).click();
    await expect(strategyNode).toContainText('信息密度', { timeout: 8_000 });
    await strategyNode.getByRole('button', { name: '抖音', exact: true }).click();
    await expect(strategyNode).toContainText('完播率', { timeout: 8_000 });

    // 4. 选中第 2 镜 → 验证右侧副驾驶显示「当前选中：第 2 镜」+ 上游参考，并让真实 DeepSeek 改口播且拉出对比分支
    const shot2 = shotNodes.nth(1);
    const shot2BeforeText = await shot2.innerText();
    await shot2.click();

    const copilot = page.getByLabel('右侧 AI 副驾驶');
    await expect(copilot).toContainText(/当前选中：第 2 镜/, { timeout: 8_000 });
    await expect(copilot).toContainText(/上游/);

    const countBeforeBranch = await shotNodes.count();
    const chatBox = copilot.locator('textarea');
    await chatBox.fill(
      '请结合上游连线参考，做两件事并直接调用画布工具：1) 用 canvas_update_node 把当前选中的第2镜口播改得更接地气、带一点生活口语反差；2) 用 canvas_add_branch 从第2镜拉出一个“方案B：反转视角”的对比分支节点。'
    );
    await chatBox.press('Enter');

    // Wait for real DeepSeek to finish tool calls and SSE to update the canvas
    await expect(page.getByLabel('停止回复')).toBeVisible({ timeout: 15_000 }).catch(() => {});
    await expect(page.getByLabel('停止回复')).toBeHidden({ timeout: 90_000 });
    await page.waitForTimeout(800);

    const shot2AfterText = await shot2.innerText();
    const countAfterAiBranch = await shotNodes.count();
    expect(shot2AfterText).not.toBe(shot2BeforeText);
    // Ensure a branch exists (either created by AI or fallback UI B分支 button if model skipped 2nd tool)
    if (countAfterAiBranch <= countBeforeBranch) {
      await shot2.hover();
      await shot2.getByRole('button', { name: /B分支/ }).click();
      await expect(shotNodes).toHaveCount(countBeforeBranch + 1, { timeout: 10_000 });
    } else {
      expect(countAfterAiBranch).toBeGreaterThan(countBeforeBranch);
    }

    await page.getByTestId('canvas-auto-layout').click();
    await page.waitForTimeout(500);

    // Switch to Dark theme (小云雀风) & capture screenshot
    await page.getByLabel('切换深色主题').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: '../data/e2e_screenshots/v3_canvas_02_dark_branch_copilot.png',
      fullPage: false,
    });

    // 5. 测试左侧可抽拉「项目资产库」：先从画布删掉灵感节点，再打开左侧资产库确认已自动沉淀（显示「可拖回」），一键拖回画布
    const sourceNodes = page.locator('[data-testid^="canvas-node-source-"]');
    const initialSourceCount = await sourceNodes.count();
    if (initialSourceCount > 0) {
      const firstSrc = sourceNodes.first();
      await firstSrc.hover();
      await firstSrc.getByTitle(/从画布移除/).click();
      await expect(sourceNodes).toHaveCount(initialSourceCount - 1, { timeout: 8_000 });
    }

    await page.getByTestId('toggle-asset-drawer').click();
    const drawer = page.getByTestId('project-asset-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('[data-testid^="asset-drawer-item-"]').first()).toBeVisible({
      timeout: 10_000,
    });
    if (initialSourceCount > 0) {
      await expect(drawer).toContainText('可拖回', { timeout: 8_000 });
      await page.screenshot({
        path: '../data/e2e_screenshots/v3_canvas_03_asset_drawer.png',
        fullPage: false,
      });
      await drawer.getByRole('button', { name: /\+ 拖回画布/ }).first().click();
      await expect(sourceNodes).toHaveCount(initialSourceCount, { timeout: 8_000 });
    }
    await page.getByTestId('toggle-asset-drawer').click();
    await expect(drawer).toBeHidden();

    // Switch back to Light theme for compliance screenshot contrast check
    await page.getByLabel('切换浅色主题').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // 6. 测试节点内双击轻编辑 + 违禁词高亮扫雷与一键替换
    const shot1 = shotNodes.first();
    await shot1.dblclick();
    const spokenTextarea = shot1.locator('textarea');
    await expect(spokenTextarea).toBeVisible({ timeout: 6_000 });
    await spokenTextarea.fill('家人们谁懂啊，这是全网第一的省钱大招，100%有效，赶紧加微信领取！');
    await shot1.getByRole('button', { name: /保存/ }).click();
    await expect(spokenTextarea).toBeHidden({ timeout: 8_000 });

    // Run Compliance Scanner
    await page.getByTestId('canvas-compliance-btn').click();
    const compPopover = page.getByTestId('compliance-popover');
    await expect(compPopover).toBeVisible({ timeout: 10_000 });
    await expect(compPopover).toContainText('全网第一');
    await expect(compPopover).toContainText('100%');
    await expect(compPopover).toContainText('加微信');
    // Verify inline highlight button directly on Shot 1 node
    await expect(shot1.getByRole('button', { name: '全网第一' })).toBeVisible();

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_canvas_04_compliance_highlight.png',
      fullPage: false,
    });

    // Click one-click replace all
    await compPopover.getByRole('button', { name: /全部一键替换/ }).click();
    await expect(compPopover).toContainText('全画布合规通过', { timeout: 15_000 });
    await expect(shot1).not.toContainText('全网第一');
    await expect(shot1).not.toContainText('加微信');
    await compPopover.getByLabel('关闭扫雷面板').click();

    // 7. 测试全屏「开拍提词器」模式（字号、语速 3.5~5 字/秒、镜像翻转、空格暂停、顶部同步镜号与画面动作）
    await page.getByTestId('canvas-teleprompter-btn').click();
    const prompter = page.getByTestId('teleprompter-modal');
    await expect(prompter).toBeVisible({ timeout: 8_000 });
    await expect(prompter.getByTestId('teleprompter-current-shot')).toContainText(/第 \d+ \/ \d+ 镜/);
    await expect(prompter.getByTestId('teleprompter-current-camera')).toBeVisible();

    // Adjust font size & speaking speed
    await prompter.getByLabel('增大字号').click();
    await expect(prompter.getByTestId('teleprompter-font-label')).toHaveText('50px');
    await prompter.getByLabel('提词语速').fill('4.6');
    await expect(prompter.getByTestId('teleprompter-speed-label')).toHaveText('4.6 字/秒');

    // Toggle Mirror Flip
    await prompter.getByTestId('teleprompter-mirror-btn').click();
    await expect(prompter.getByTestId('teleprompter-stage')).toHaveClass(/scale-x-\[-1\]/);
    await prompter.getByTestId('teleprompter-mirror-btn').click();
    await expect(prompter.getByTestId('teleprompter-stage')).not.toHaveClass(/scale-x-\[-1\]/);

    // Space to start smooth scrolling, verify scrollTop advances, Space to pause
    const stage = prompter.getByTestId('teleprompter-stage');
    const scrollBefore = await stage.evaluate((el) => el.scrollTop);
    await page.keyboard.press('Space');
    await page.waitForTimeout(900);
    await page.keyboard.press('Space');
    const scrollAfter = await stage.evaluate((el) => el.scrollTop);
    expect(scrollAfter).toBeGreaterThan(scrollBefore);

    await page.screenshot({
      path: '../data/e2e_screenshots/v3_canvas_05_teleprompter.png',
      fullPage: false,
    });

    // Esc exits teleprompter
    await page.keyboard.press('Escape');
    await expect(prompter).toBeHidden({ timeout: 5_000 });

    // Verify Export menu has Markdown & CSV
    await page.getByTestId('canvas-export-btn').click();
    await expect(page.getByRole('button', { name: /导出 Markdown/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /导出 Excel 表格/ })).toBeVisible();
    await page.getByTestId('canvas-export-btn').click();

    // 8. 刷新页面验证画布节点与 DSH 聊天记录自动恢复
    await page.reload();
    await expect(page.locator('[data-testid^="canvas-node-shot-"]').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByLabel('右侧 AI 副驾驶')).toContainText('方案B', { timeout: 15_000 });

    // 9. 移动端 375px 适配与零横向溢出检查
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(400);
    // Close copilot on mobile to inspect canvas viewport
    const closeCopilotBtn = page.getByLabel('收起副驾驶');
    if (await closeCopilotBtn.isVisible()) {
      await closeCopilotBtn.click();
    }
    await page.waitForTimeout(300);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(hasOverflow).toBe(false);
    await page.screenshot({
      path: '../data/e2e_screenshots/v3_canvas_06_mobile.png',
      fullPage: false,
    });

    expect(pageErrors).toEqual([]);
  });
});
