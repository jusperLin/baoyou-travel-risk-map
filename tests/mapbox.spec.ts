import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

async function hasMapboxToken() {
  if (process.env.VITE_MAPBOX_ACCESS_TOKEN?.trim()) return true;
  for (const path of ['.env.local', '.env', '.env.development']) {
    const source = await readFile(path, 'utf8').catch(() => '');
    if (/^\s*VITE_MAPBOX_ACCESS_TOKEN\s*=\s*\S+/m.test(source)) return true;
  }
  return false;
}

async function requireLoadedMapbox(page: import('@playwright/test').Page) {
  const loaded = await page.waitForFunction(() => {
    const map = document.querySelector('[data-testid="mapbox-map"]');
    return map?.getAttribute('data-camera-phase') === 'settled' || !!map?.querySelector('.mapbox-error');
  }, undefined, { timeout: 30000 }).then(() => true, () => false);
  if (!loaded || await page.locator('[data-testid="mapbox-map"] .mapbox-error').count()) {
    test.skip(true, 'Mapbox style is unavailable in this environment; real-map interaction is not testable.');
  }
}

test('Mapbox stays light with a saved dark preference and a dark system theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('travel-risk-map-theme-mode', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('.mapbox-container')).toBeVisible();
  const workspace = page.locator('.mapbox-workspace-active');
  const stage = page.locator('.map-stage');
  const themePicker = page.locator('.mapbox-theme-picker');
  await expect(themePicker).toHaveCount(0);

  await expect.poll(() => workspace.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(233, 244, 250)');
  await expect.poll(() => stage.evaluate(element => getComputedStyle(element).backgroundImage)).toContain('radial-gradient');
  const lightAppearance = await page.evaluate(() => ({
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    stageBackground: getComputedStyle(document.querySelector('.map-stage')!).backgroundImage,
    mapBackground: getComputedStyle(document.querySelector('.mapbox-container')!).backgroundColor,
  }));

  expect(lightAppearance.colorScheme).toBe('light');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await page.evaluate(() => ({
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    stageBackground: getComputedStyle(document.querySelector('.map-stage')!).backgroundImage,
    mapBackground: getComputedStyle(document.querySelector('.mapbox-container')!).backgroundColor,
  }))).toEqual(lightAppearance);
});

test('Mapbox language button switches to Chinese and back', async ({ page }) => {
  await page.goto('/');
  const chineseButton = page.getByRole('button', { name: '切换地图为中文' });
  await expect(chineseButton).toHaveAttribute('aria-pressed', 'false');
  await chineseButton.click();
  const englishButton = page.getByRole('button', { name: '切换地图为英文' });
  await expect(englishButton).toHaveAttribute('aria-pressed', 'true');
  await englishButton.click();
  await expect(page.getByRole('button', { name: '切换地图为中文' })).toHaveAttribute('aria-pressed', 'false');
});

test('Mapbox starts province navigation without waiting for administrative geometry', async ({ page }) => {
  test.setTimeout(90000);
  test.skip(!(await hasMapboxToken()), 'Mapbox token is required for camera assertions.');

  let releaseProvinceResponse!: () => void;
  let completeProvinceResponse!: () => void;
  let provinceRequestPending = false;
  const provinceResponseGate = new Promise<void>(resolve => { releaseProvinceResponse = resolve; });
  const provinceResponseComplete = new Promise<void>(resolve => { completeProvinceResponse = resolve; });
  await page.route('**/maps/510000.json', async route => {
    provinceRequestPending = true;
    await provinceResponseGate;
    try { await route.continue(); }
    finally { completeProvinceResponse(); }
  });

  try {
    await page.goto('/');
    await requireLoadedMapbox(page);
    const provinceResponse = page.waitForResponse(response => response.url().endsWith('/maps/510000.json') && response.ok());
    await expect(page.getByRole('button', { name: '暂停地球旋转' })).toBeVisible();
    await page.getByRole('button', { name: '暂停地球旋转' }).click();
    await page.getByRole('button', { name: '理赔数据' }).click();
    const canvas = page.locator('.mapboxgl-canvas');
    await expect(page.getByRole('button', { name: '查看四川省', exact: true })).toBeVisible();
    await page.waitForTimeout(100);
    const beforeNavigation = await canvas.screenshot();

    await page.getByRole('button', { name: '查看四川省', exact: true }).click();
    await expect.poll(() => provinceRequestPending).toBeTruthy();
    await expect(page.locator('.mapbox-container')).toHaveAttribute('data-region-code', '510000');
    releaseProvinceResponse();
    await provinceResponse;
    await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0);
    await page.waitForTimeout(250);
    expect(await canvas.screenshot()).not.toEqual(beforeNavigation);
  } finally {
    releaseProvinceResponse();
  }

  await provinceResponseComplete;
  await expect(page.locator('.mapbox-container')).toHaveAttribute('data-region-code', '510000');
  await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0);
});

test('Mapbox two-level claims navigation preserves city heat and whole-municipality scope', async ({ page }) => {
  test.skip(!(await hasMapboxToken()), 'Mapbox token is required.');
  const mapRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/maps/')) mapRequests.push(request.url()); });
  await page.goto('/');
  await requireLoadedMapbox(page);
  await expect(page.locator('.mapboxgl-canvas')).toBeVisible();
  await page.getByRole('button', { name: '理赔数据', exact: true }).click();
  await page.getByRole('button', { name: '查看四川省', exact: true }).click();
  await expect(page.getByRole('heading', { name: '四川省城市排行' })).toBeVisible();
  await page.getByRole('button', { name: '查看阿坝藏族羌族自治州', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '阿坝藏族羌族自治州报案明细' })).toBeVisible();
  await page.getByRole('button', { name: '关闭阿坝藏族羌族自治州报案明细' }).click();
  await expect(page.locator('.mapbox-container')).toHaveAttribute('data-region-code', '510000');
  await expect(page.getByRole('button', { name: '查看四川省报案明细' })).toBeVisible();
  await page.getByRole('button', { name: '查看四川省报案明细' }).click();
  await expect(page.getByRole('dialog', { name: '四川省报案明细' }).locator('tbody tr').first()).toBeVisible();
  await page.getByRole('button', { name: '关闭四川省报案明细' }).click();
  const map = page.locator('.mapbox-container');
  await expect.poll(async () => Number(await map.getAttribute('data-camera-zoom'))).toBeGreaterThan(2);
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await expect(map).toHaveAttribute('data-region-code', '100000');
  await expect.poll(async () => Number(await map.getAttribute('data-camera-zoom'))).toBeCloseTo(1.7, 1);
  await page.screenshot({ path: 'artifacts/screenshots/mapbox-national-after-return.png', fullPage: true });
  await page.getByRole('button', { name: '查看重庆市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '重庆市理赔汇总' })).toBeVisible();
  await expect(page.locator('.mapbox-container')).toHaveAttribute('data-region-code', '500000');
  await expect(page.getByRole('button', { name: '查看重庆市报案明细' })).toBeVisible();
  await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0);
  expect(mapRequests.some(url => /\/maps\/(513200|500000)\.json/.test(url))).toBe(false);
});
for (const reducedMotion of [false, true]) test(`Mapbox Luoyang opens city claims after focus with reduced motion ${reducedMotion}`, async ({ page }) => {
  test.skip(!(await hasMapboxToken()), 'Mapbox token is required.');
  await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  if (reducedMotion) await page.setViewportSize({ width: 390, height: 844 });
  const boundaries: string[] = [];
  page.on('request', request => { if (request.url().includes('/maps/')) boundaries.push(request.url()); });
  await page.goto('/');
  await requireLoadedMapbox(page);
  const summaryResponse = page.waitForResponse(r => r.url().includes('/risk/summary?') && new URL(r.url()).searchParams.get('province') === '410000' && r.ok());
  const provinceBoundary = page.waitForResponse(r => r.url().endsWith('/maps/410000.json') && r.ok());
  await expect(page.locator('.mapboxgl-canvas')).toBeVisible();
  await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0);
  await page.getByRole('button', { name: '理赔数据', exact: true }).click();
  await page.getByRole('button', { name: '查看河南省', exact: true }).click();
  const summary = await (await summaryResponse).json();
  await provinceBoundary;
  const luoyang = summary.regions.find((region: { adcode: string }) => region.adcode === '410300');
  await expect(page.getByRole('heading', { name: '河南省城市排行' })).toBeVisible();
  const response = page.waitForResponse(r => r.url().includes('/risk/claims?') && new URL(r.url()).searchParams.get('city') === '410300' && r.ok());
  await page.getByRole('button', { name: '查看洛阳市', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '洛阳市报案明细' });
  await expect(dialog).toBeVisible();
  const casesResponse = await response;
  const cases = await casesResponse.json();
  expect(cases.total).toBeGreaterThan(0);
  expect(cases.total).toBeLessThanOrEqual(luoyang.count);
  expect(cases.totalPaidFen).toBeLessThanOrEqual(luoyang.paidFen);
  const parameters = new URL(casesResponse.url()).searchParams;
  expect(parameters.get('start')).toBe(summary.start);
  expect(parameters.get('end')).toBe(summary.end);
  expect(parameters.get('type')).toBe(summary.type);
  expect(new URL(casesResponse.url()).searchParams.get('province')).toBe('410000');
  await expect(dialog.locator('tbody tr').first()).toBeVisible();
  await expect(dialog).toContainText('河南省 / 洛阳市');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: `artifacts/screenshots/luoyang-city-claims-mapbox-${reducedMotion ? 'mobile' : 'desktop'}.png` });
  await dialog.getByRole('button', { name: '关闭洛阳市报案明细' }).click();
  await expect(page.locator('.mapbox-container')).toHaveAttribute('data-region-code', '410000');
  await expect(page.getByRole('navigation', { name: '地图层级' })).not.toContainText('洛阳市');
  expect(boundaries.some(url => url.includes('/maps/410300.json'))).toBe(false);
  await page.getByRole('button', { name: '查看洛阳市', exact: true }).click();
  await expect(dialog).toBeVisible();
  if (cases.total > 8) {
    const pageTwo = page.waitForResponse(r => r.url().includes('/risk/claims?') && new URL(r.url()).searchParams.get('city') === '410300' && new URL(r.url()).searchParams.get('page') === '2' && r.ok());
    await dialog.getByRole('button', { name: '下一页案件' }).click();
    const second = await (await pageTwo).json();
    expect(second.total).toBe(cases.total);
    expect(second.items[0].id).not.toBe(cases.items[0].id);
    await expect(dialog).toContainText(`2 / ${Math.ceil(cases.total / 8)}`);
  }
  await dialog.getByRole('button', { name: '关闭洛阳市报案明细' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '查看河南省报案明细' }).click();
  await expect(page.getByRole('dialog', { name: '河南省报案明细' })).toBeVisible();
});
test('Mapbox rotation can be paused and resumed', async ({ page }) => {
  await page.goto('/');
  const resumeButton = page.getByRole('button', { name: '恢复地球旋转' });
  await expect(resumeButton).toHaveAttribute('aria-pressed', 'true');
  await resumeButton.click();
  const pauseButton = page.getByRole('button', { name: '暂停地球旋转' });
  await expect(pauseButton).toHaveAttribute('aria-pressed', 'false');
  await pauseButton.click();
  await expect(page.getByRole('button', { name: '恢复地球旋转' })).toHaveAttribute('aria-pressed', 'true');
});

test('ranking hover keeps the selected appearance without toggling list state', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '理赔数据' }).click();
  const row = page.locator('.ranking-item').first();
  await expect(row).toBeVisible();
  await row.evaluate(element => { (element as HTMLElement).style.transition = 'none'; });
  await row.hover();
  await expect(row).not.toHaveClass(/is-active/);
  const hoverStyle = await row.evaluate(element => {
    const style = getComputedStyle(element);
    return { backgroundColor: style.backgroundColor, borderColor: style.borderColor, boxShadow: style.boxShadow };
  });
  await page.mouse.move(700, 20);
  await page.waitForTimeout(200);
  const activeStyle = await row.evaluate(element => {
    element.classList.add('is-active');
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const style = getComputedStyle(element);
      const result = { backgroundColor: style.backgroundColor, borderColor: style.borderColor, boxShadow: style.boxShadow };
      element.classList.remove('is-active');
      resolve(result);
    })));
  });
  expect(hoverStyle).toEqual(activeStyle);
});

test('drawer avoidance translates map controls without changing their resting position or duration', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const controls = page.locator('.mapbox-workspace-active .map-controls');
  const resting = await controls.boundingBox();
  expect(resting).not.toBeNull();
  const restingStyle = await controls.evaluate(element => {
    const style = getComputedStyle(element);
    return { right: style.right, transitionDuration: style.transitionDuration, transitionProperty: style.transitionProperty };
  });
  const drawerWidth = await page.locator('.mapbox-claims-drawer').evaluate(element => element.getBoundingClientRect().width);

  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-workspace-active')).toHaveAttribute('data-claims-open', 'true');
  await page.waitForTimeout(300);
  const shifted = await controls.boundingBox();
  const shiftedStyle = await controls.evaluate(element => {
    const style = getComputedStyle(element);
    return { right: style.right, transitionDuration: style.transitionDuration, transitionProperty: style.transitionProperty, transform: style.transform };
  });

  expect(shifted).not.toBeNull();
  expect(shifted!.x).toBeCloseTo(resting!.x - drawerWidth - 6, 0);
  expect(shifted!.y).toBeCloseTo(resting!.y, 0);
  expect(shiftedStyle.right).toBe(restingStyle.right);
  expect(shiftedStyle.transitionDuration).toBe(restingStyle.transitionDuration);
  expect(shiftedStyle.transitionProperty).not.toContain('right');
});

test('drawer fallback glass uses the reduced blur while the topbar keeps its own material', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '理赔数据' }).click();
  const scene = page.locator('.mapbox-glass-scene');
  await scene.evaluate(element => element.setAttribute('data-glass-ready', 'false'));
  await expect.poll(() => page.locator('.mapbox-claims-drawer').evaluate(element => getComputedStyle(element).backdropFilter)).toContain('blur(8px)');
  expect(await page.locator('.mapbox-topbar').evaluate(element => getComputedStyle(element).backdropFilter)).not.toContain('blur(8px)');
});

test('Mapbox enters the national view with a pitched intro camera', async ({ page }) => {
  test.setTimeout(90000);
  test.skip(!(await hasMapboxToken()), 'Mapbox token is required for camera assertions.');

  await page.addInitScript(() => {
    const phases: string[] = [];
    (window as Window & { __mapCameraPhases?: string[] }).__mapCameraPhases = phases;
    new MutationObserver(records => {
      for (const record of records) {
        const phase = (record.target as Element).getAttribute('data-camera-phase');
        if (phase && phases.at(-1) !== phase) phases.push(phase);
      }
    }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-camera-phase'] });
  });
  await page.goto('/');
  const map = page.getByTestId('mapbox-map');
  await expect(map).toBeVisible();
  await requireLoadedMapbox(page);
  await expect(map).toHaveAttribute('data-camera-phase', 'settled', { timeout: 5000 });
  await expect.poll(() => page.evaluate(() => (window as Window & { __mapCameraPhases?: string[] }).__mapCameraPhases || []))
    .toEqual(['intro', 'settled']);
});

test('Mapbox notification panel switches categories and stays within a mobile viewport', async ({ page }) => {
  await page.route('**/api/v1/notices/consular-safety**', route => route.fulfill({ json: {
    sourceUrl: 'https://cs.mfa.gov.cn/aqtx/',
    items: [
      '提醒中国公民暂勿前往塔吉克斯坦和阿富汗边境地区',
      '提醒中国公民谨慎赴帕劳旅游',
      '提醒在委内瑞拉中国公民加强安全防范',
      '提醒中国公民近期避免前往日本',
      '提醒中国公民近期谨慎前往刚果（金）',
      '提醒中国公民暂勿前往伊朗',
    ].map((title, index) => ({
      sourceId: `t20261103_1234567${index}`, title,
      topicCategory: (['destination_risk', 'weather', 'personal_security', 'natural_disaster', 'local_rules', 'other_risk'] as const)[index],
      noticeType: index === 0 ? 'do_not_travel' : 'safety_reminder',
      country: '日本', consulateName: '驻大阪总领事馆',
      publishedAt: '2026-11-03T09:30:00+08:00', content: '请关注官方安全提醒并做好应急准备。',
      sourceUrl: `https://cs.mfa.gov.cn/aqtx/202611/t20261103_1234567${index}.html`,
      contentHash: 'a'.repeat(64), fetchedAt: '2026-11-03T01:30:00.000Z',
    })),
    lastAttemptAt: '2026-11-03T01:30:00.000Z', lastSuccessAt: '2026-11-03T01:30:00.000Z', lastError: null,
  } }));
  await page.goto('/');
  const noticeButton = page.getByRole('button', { name: '资讯与公告' });
  const noticePanel = page.locator('#mapbox-notice-drawer');
  await expect(page.locator('.mapbox-top-nav .mapbox-top-action').last()).toHaveAttribute('aria-label', '资讯与公告');

  await noticeButton.click();
  await expect(noticePanel).toHaveAttribute('data-open', 'true');
  await expect(page.locator('#mapbox-notice-content')).toContainText('提醒中国公民暂勿前往塔吉克斯坦和阿富汗边境地区');
  await expect(page.locator('.mapbox-notice-item')).toHaveCount(5);
  await expect(page.locator('.mapbox-notice-level--destination_risk')).toHaveCount(1);
  await expect(page.locator('.mapbox-notice-level--weather')).toHaveCount(1);
  await expect(page.locator('.mapbox-notice-level--reminder')).toHaveCount(5);
  await expect(page.locator('.mapbox-notice-status').first()).toHaveText('重点关注');
  await expect(page.locator('.mapbox-notice-status').nth(1)).toHaveText('安全提醒');
  await expect(page.locator('.mapbox-notice-title').first()).toHaveCSS('font-size', '16px');
  await expect(page.locator('.mapbox-notice-title').first()).toHaveCSS('font-weight', '700');
  await expect(page.locator('.mapbox-notice-item').first()).toHaveCSS('border-radius', '8px');
  await expect(page.locator('.mapbox-notice-item').first()).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.93)');
  const firstMeta = page.locator('.mapbox-notice-meta').first();
  const metaMainBounds = await firstMeta.locator('.mapbox-notice-meta-main').boundingBox();
  const topicBounds = await firstMeta.locator('.mapbox-notice-level').boundingBox();
  const locationBounds = await firstMeta.locator('.mapbox-notice-location').boundingBox();
  const statusBounds = await firstMeta.locator('.mapbox-notice-status').boundingBox();
  expect(metaMainBounds && topicBounds && locationBounds && statusBounds).toBeTruthy();
  expect(locationBounds!.y + locationBounds!.height).toBeLessThanOrEqual(metaMainBounds!.y + metaMainBounds!.height);
  expect(metaMainBounds!.height).toBeLessThanOrEqual(50);
  expect(statusBounds!.x).toBeGreaterThanOrEqual(metaMainBounds!.x + metaMainBounds!.width);
  await expect(page.locator('.mapbox-notice-card-footer').first()).toContainText('来源：驻大阪总领事馆');
  await expect(page.locator('.mapbox-notice-card-footer a').first()).toHaveAttribute('href', 'https://cs.mfa.gov.cn/aqtx/202611/t20261103_12345670.html');
  await page.getByRole('button', { name: '主题', exact: true }).click();
  await page.getByRole('menuitem', { name: '天气（1）', exact: true }).click();
  await expect(page.locator('.mapbox-notice-item')).toHaveCount(1);
  await expect(page.locator('.mapbox-notice-title')).toContainText('提醒中国公民谨慎赴帕劳旅游');
  await page.getByRole('button', { name: '主题', exact: true }).click();
  await page.getByRole('menuitem', { name: '全部主题（6）', exact: true }).click();
  await expect(page.locator('.mapbox-notice-item')).toHaveCount(5);
  await page.getByRole('button', { name: '下一页安全提醒' }).click();
  await expect(page.locator('.mapbox-notice-item')).toHaveCount(1);
  await expect(page.locator('.mapbox-notice-pagination')).toContainText('第 2 / 2 页');
  await page.getByRole('button', { name: '上一页安全提醒' }).click();
  await expect(page.locator('.mapbox-notice-item')).toHaveCount(5);
  const sourceFooter = page.locator('.mapbox-notice-source');
  await sourceFooter.locator('summary').click();
  await expect(sourceFooter.getByRole('link').first()).toHaveAttribute('href', 'https://cs.mfa.gov.cn/aqtx/');
  await expect(sourceFooter).toContainText('最近同步');
  const noticeListBounds = await page.locator('.mapbox-notice-list').boundingBox();
  const sourceBounds = await sourceFooter.boundingBox();
  expect(noticeListBounds).not.toBeNull();
  expect(sourceBounds).not.toBeNull();
  expect(sourceBounds!.y).toBeGreaterThan(noticeListBounds!.y);
  const internationalTab = page.getByRole('tab', { name: '国际动态' });
  const projectTab = page.getByRole('tab', { name: '项目公告' });
  await expect(internationalTab).toHaveAttribute('aria-selected', 'true');
  await expect(projectTab).toHaveAttribute('aria-selected', 'false');
  await projectTab.click();
  await expect(projectTab).toHaveAttribute('aria-selected', 'true');
  await expect(internationalTab).toHaveAttribute('aria-selected', 'false');
  await expect(page.locator('.mapbox-notice-tab-indicator')).toHaveCount(0);
  await expect(noticePanel).toContainText('暂无项目公告');

  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(noticePanel).toHaveAttribute('data-open', 'false');
  await noticeButton.click();
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'false');
  await page.keyboard.press('Escape');
  await expect(noticePanel).toHaveAttribute('data-open', 'false');

  await page.setViewportSize({ width: 390, height: 844 });
  await noticeButton.click();
  await expect(noticePanel).toBeVisible();
  await page.getByRole('tab', { name: '国际动态' }).click();
  await expect(page.locator('.mapbox-notice-source')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  const bounds = await noticePanel.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  const sourceMobileBounds = await page.locator('.mapbox-notice-source').boundingBox();
  expect(sourceMobileBounds).not.toBeNull();
  expect(sourceMobileBounds!.y + sourceMobileBounds!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
});

test('mobile controls move the threshold legend into the left map space', async ({ page }) => {
  await page.setViewportSize({ width: 575, height: 844 });
  await page.goto('/');
  const legend = page.locator('.mapbox-threshold-legend');
  const controls = page.getByRole('region', { name: '地图控制' });
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(controls).toHaveAttribute('data-open', 'true');
  const legendBounds = await legend.boundingBox();
  const controlsBounds = await controls.boundingBox();
  expect(legendBounds && controlsBounds).toBeTruthy();
  expect(legendBounds!.x).toBeLessThan(controlsBounds!.x);
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await expect.poll(async () => (await legend.boundingBox())?.x ?? Infinity).toBeGreaterThan(controlsBounds!.x);
});

test('Mapbox workspace and controls stay aligned to the viewport edges', async ({ page }) => {
  const workspace = page.locator('.mapbox-workspace-active');
  for (const viewport of [{ width: 1528, height: 698 }, { width: 1920, height: 870 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('button', { name: '地图控制' })).toBeVisible();
    await expect(page.locator('.mapbox-container')).toBeVisible();
    const widths = await page.evaluate(() => {
      const selectors = [
        '.mapbox-workspace-active', '.mapbox-preview-panel', '.mapbox-glass-scene',
        '.mapbox-glass-content', '.map-stage', '.mapbox-container',
      ];
      return Object.fromEntries(selectors.map(selector => {
        const element = document.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        return [selector, rect ? { width: rect.width, right: rect.right } : null];
      }));
    });
    for (const [selector, rect] of Object.entries(widths)) {
      expect(rect, `${selector} bounds at ${viewport.width}px`).not.toBeNull();
      expect((rect as { width: number }).width, `${selector} width at ${viewport.width}px`).toBeCloseTo(viewport.width, 0);
      expect((rect as { right: number }).right, `${selector} right edge at ${viewport.width}px`).toBeCloseTo(viewport.width, 0);
    }
  }

  await page.getByRole('button', { name: '地图控制' }).click();
  const controls = page.getByRole('region', { name: '地图控制' });
  await expect(controls).toBeVisible();
  await expect.poll(async () => {
    const bounds = await controls.boundingBox();
    return bounds ? Math.abs((await workspace.evaluate(element => element.getBoundingClientRect().right)) - 18 - (bounds.x + bounds.width)) : Infinity;
  }).toBeLessThanOrEqual(2);
  const toolbar = page.locator('.map-controls');
  await expect.poll(async () => {
    const toolbarBounds = await toolbar.boundingBox();
    const panelBounds = await controls.boundingBox();
    return toolbarBounds && panelBounds ? panelBounds.x - toolbarBounds.x - toolbarBounds.width : -Infinity;
  }).toBeCloseTo(8, 0);
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  const claimsDrawer = page.locator('.mapbox-claims-drawer');
  await expect(claimsDrawer).toHaveAttribute('data-open', 'true');
  await expect.poll(async () => {
    const toolbarBounds = await toolbar.boundingBox();
    const drawerBounds = await claimsDrawer.boundingBox();
    return toolbarBounds && drawerBounds ? drawerBounds.x - toolbarBounds.x - toolbarBounds.width : -Infinity;
  }).toBeCloseTo(8, 0);

  await page.getByRole('button', { name: '理赔数据' }).click();
  await page.getByRole('button', { name: '资讯与公告' }).click();
  const noticeDrawer = page.locator('.mapbox-notice-drawer');
  await expect(noticeDrawer).toHaveAttribute('data-open', 'true');
  await expect.poll(async () => {
    const toolbarBounds = await toolbar.boundingBox();
    const drawerBounds = await noticeDrawer.boundingBox();
    return toolbarBounds && drawerBounds ? drawerBounds.x - toolbarBounds.x - toolbarBounds.width : -Infinity;
  }).toBeCloseTo(8, 0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(page.locator('.map-controls')).toBeHidden();
});

test('closed data drawers cannot scroll the map scene horizontally', async ({ page }) => {
  await page.setViewportSize({ width: 1528, height: 698 });
  await page.goto('/');
  const scene = page.locator('.mapbox-glass-scene');
  const mapStage = page.locator('.map-stage');
  const claimsButton = page.getByRole('button', { name: '理赔数据' });

  async function expectMapAligned() {
    const alignment = await scene.evaluate(element => {
      element.scrollLeft = element.scrollWidth;
      const bounds = document.querySelector('.map-stage')!.getBoundingClientRect();
      return { scrollLeft: element.scrollLeft, left: bounds.left, right: bounds.right };
    });
    expect(alignment.scrollLeft).toBe(0);
    expect(alignment.left).toBeCloseTo(0, 0);
    expect(alignment.right).toBeCloseTo(1528, 0);
  }

  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'false');
  await expectMapAligned();
  await claimsButton.click();
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'true');
  await expectMapAligned();
  await claimsButton.click();
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'false');
  await expectMapAligned();
  await expect(mapStage).toBeVisible();
});

test('threshold legend slides with the right drawers and returns when they close', async ({ page }) => {
  await page.setViewportSize({ width: 1528, height: 698 });
  await page.goto('/');
  const legend = page.locator('.mapbox-threshold-legend');
  const labels = page.locator('.mapbox-threshold-labels');
  const initial = await legend.boundingBox();
  const initialLabels = await labels.boundingBox();
  expect(initial && initialLabels).toBeTruthy();

  for (const drawer of [
    { button: '理赔数据', close: '关闭理赔面板', selector: '.mapbox-claims-drawer' },
    { button: '资讯与公告', close: '关闭资讯与公告', selector: '.mapbox-notice-drawer' },
  ]) {
    await page.getByRole('button', { name: drawer.button }).click();
    const panel = page.locator(drawer.selector);
    await expect(panel).toHaveAttribute('data-open', 'true');
    await expect.poll(async () => {
      const panelBounds = await panel.boundingBox();
      const legendBounds = await legend.boundingBox();
      return panelBounds && legendBounds ? panelBounds.x - (legendBounds.x + legendBounds.width) : -Infinity;
    }).toBeCloseTo(12, 1);
    const panelBounds = await panel.boundingBox();
    const legendBounds = await legend.boundingBox();
    const labelBounds = await labels.boundingBox();
    expect(panelBounds && legendBounds && labelBounds).toBeTruthy();
    expect(legendBounds!.x + legendBounds!.width).toBeLessThan(panelBounds!.x);
    expect(labelBounds!.x - legendBounds!.x).toBeCloseTo(initialLabels!.x - initial!.x, 1);

    await page.getByRole('button', { name: drawer.close }).click();
    await expect(panel).toHaveAttribute('data-open', 'false');
    await expect.poll(async () => (await legend.boundingBox())?.x ?? Infinity).toBeCloseTo(initial!.x, 1);
    await expect.poll(async () => (await labels.boundingBox())?.x ?? Infinity).toBeCloseTo(initialLabels!.x, 1);
  }
});

test('Mapbox canvas fills a 125% display-scaled viewport', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1528, height: 698 }, deviceScaleFactor: 1.25 });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('button', { name: '地图控制' })).toBeVisible();
  await expect(page.locator('.mapboxgl-canvas')).toBeAttached();
  const bounds = await page.evaluate(() => {
    const selectors = [
      '.mapbox-workspace-active', '.mapbox-preview-panel', '.mapbox-glass-scene',
      '.mapbox-glass-content', '.map-stage', '.mapbox-container', '.mapbox-canvas',
      '.mapboxgl-canvas-container', '.mapboxgl-canvas',
    ];
    const bounds = Object.fromEntries(selectors.map(selector => {
      const element = document.querySelector(selector);
      const rect = element?.getBoundingClientRect();
      return [selector, rect ? { left: rect.left, right: rect.right, width: rect.width } : null];
    }));
    const canvas = document.querySelector<HTMLCanvasElement>('.mapboxgl-canvas');
    return { bounds, canvasWidth: canvas?.width ?? null, devicePixelRatio };
  });
  for (const [selector, rect] of Object.entries(bounds.bounds)) {
    expect(rect, `${selector} bounds`).not.toBeNull();
    expect((rect as { width: number }).width, `${selector} width`).toBeCloseTo(1528, 0);
    expect((rect as { right: number }).right, `${selector} right edge`).toBeCloseTo(1528, 0);
  }
  expect(bounds.canvasWidth).toBeCloseTo(1528 * bounds.devicePixelRatio, 0);
  await context.close();
});

test('Mapbox preview uses glass navigation, paired data drawers and responsive controls', async ({ page }) => {
  test.setTimeout(90000);
  const nationalQueries: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (/\/api\/v1\/weather\/national\/(forecast|alerts)$/.test(url.pathname)) nationalQueries.push(url.pathname);
  });
  await page.goto('/');
  expect(nationalQueries).toEqual([]);
  await expect(page.getByTestId('mapbox-map')).toBeVisible();

  await expect(page.locator('.site-header')).toHaveCount(0);
  await expect(page.locator('.mapbox-topbar')).toBeVisible();
  const logo = page.getByRole('link', { name: '访问保游网' });
  await expect(logo).toBeVisible();
  await expect(logo.locator('img')).toHaveAttribute('src', '/brand/baoyou-logo-ai-transparent.png');
  await expect(page.locator('.mapbox-theme-picker')).toHaveCount(0);
  await expect(page.locator('.back-map')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '地图层级' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '旅行风险地图' })).toBeVisible();
  await expect(page.getByRole('button', { name: '天气 API' })).toBeVisible();
  await expect(page.getByRole('button', { name: '理赔数据' })).toBeVisible();
  await expect(page.getByRole('button', { name: '地图控制' })).toBeVisible();
  await expect(page.getByRole('button', { name: '搜索目的地' })).toBeVisible();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'false');
  const claimsDrawer = page.locator('.mapbox-claims-drawer');
  await expect(claimsDrawer).toHaveAttribute('data-open', 'false');
  await expect.poll(() => claimsDrawer.evaluate(element => getComputedStyle(element).visibility)).toBe('hidden');
  await expect.poll(() => claimsDrawer.evaluate(element => parseFloat(getComputedStyle(element).width))).toBeGreaterThan(300);
  await expect(claimsDrawer).toHaveCSS('box-shadow', 'none');
  await expect(claimsDrawer).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.side-panel')).toHaveCount(0);
  await expect.poll(() => page.locator('.mapbox-workspace-active .map-panel').evaluate(element => getComputedStyle(element).position)).toBe('absolute');

  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(page.getByRole('region', { name: '地图控制' })).toBeVisible();
  const claimsHeat = page.getByRole('switch', { name: '显示理赔热力图层' });
  const weatherLayer = page.getByRole('switch', { name: '显示天气风险图层' });
  await expect(claimsHeat).toBeChecked();
  await expect(weatherLayer).not.toBeChecked();
  await expect(weatherLayer).not.toBeChecked();
  await page.getByRole('button', { name: '关闭地图控制' }).click();

  const nationalWeather = Promise.all([
    page.waitForResponse(response => response.url().includes('/api/v1/weather/national/forecast') && response.ok()),
    page.waitForResponse(response => response.url().includes('/api/v1/weather/national/alerts') && response.ok()),
  ]);
  await page.getByRole('button', { name: '天气 API' }).click();
  await nationalWeather;
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('heading', { name: '保游提示未来 7 天重点天气' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '当前官方预警' })).toBeVisible();
  await expect(page.locator('.mapbox-forecast-block .forecast-day')).toHaveCount(7);
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();
  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('switch', { name: '显示天气风险图层' }).click();
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/mapbox-preview-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: '旅行风险地图' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole('button', { name: '天气 API' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await page.getByRole('button', { name: '天气 API' }).click();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'false');
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'true');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'false');
  await page.getByRole('button', { name: '搜索目的地' }).click();
  await expect(page.getByRole('textbox', { name: '搜索省市区县' })).toBeVisible();
  await page.getByRole('textbox', { name: '搜索省市区县' }).fill('杭州');
  await page.getByRole('button', { name: /杭州市.*城市/ }).click();
  await expect(page.getByRole('textbox', { name: '搜索省市区县' })).toHaveCount(0);
  const hierarchy = page.getByRole('navigation', { name: '地图层级' });
  await expect(hierarchy).toBeVisible();
  await expect(hierarchy).toHaveCSS('height', '40px');
  await expect(hierarchy).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(hierarchy).toHaveCSS('border-top-width', '0px');
  await expect(hierarchy).toHaveCSS('box-shadow', 'none');
  await expect(hierarchy).toContainText('全国');
  await expect(hierarchy).toContainText('浙江省');
  await expect(hierarchy).not.toContainText('杭州市');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: 'artifacts/screenshots/mapbox-preview-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await hierarchy.getByRole('tab', { name: '浙江省', exact: true }).click();
  await expect(hierarchy.locator('.t-tab[aria-selected="true"]')).toHaveText('浙江省');
  await expect(hierarchy).not.toContainText('杭州市');
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.getByRole('button', { name: '切换到基础地图' })).toHaveCount(0);
  await expect(page.locator('.map-canvas')).toHaveCount(0);
});

test('Mapbox navigation and drawers fit desktop, tablet, and phone widths', async ({ page }) => {
  await page.goto('/');
  const weather = page.locator('.mapbox-weather-drawer');
  const claims = page.locator('.mapbox-claims-drawer');
  const topbar = page.locator('.mapbox-topbar');

  for (const width of [1440, 1024, 900, 820, 768, 761, 760, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(topbar).toBeVisible();
    await expect(page.getByRole('button', { name: '资讯与公告' })).toBeVisible();
    await page.getByRole('button', { name: '理赔数据' }).click();
    await expect(claims).toHaveAttribute('data-open', 'true');
    await expect.poll(() => claims.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth;
    })).toBeTruthy();

    const drawerBounds = await claims.boundingBox();
    const topbarBounds = await topbar.boundingBox();
    expect(drawerBounds).not.toBeNull();
    expect(topbarBounds).not.toBeNull();
    expect(drawerBounds!.x).toBeGreaterThanOrEqual(0);
    expect(drawerBounds!.x + drawerBounds!.width).toBeLessThanOrEqual(width);
    expect(drawerBounds!.y).toBeGreaterThanOrEqual(topbarBounds!.y + topbarBounds!.height - 1);
    expect(drawerBounds!.y + drawerBounds!.height).toBeLessThanOrEqual(844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

    await page.getByRole('button', { name: '天气 API' }).click();
    await expect(weather).toHaveAttribute('data-open', 'true');
    if (width <= 900) await expect(claims).toHaveAttribute('data-open', 'false');
    else await expect(claims).toHaveAttribute('data-open', 'true');
    await page.getByRole('button', { name: '天气 API' }).click();
    await page.getByRole('button', { name: '理赔数据' }).click();
    if (await claims.getAttribute('data-open') === 'true') await page.getByRole('button', { name: '理赔数据' }).click();
  }
});

test('SVG query parameter cannot select a retired map renderer', async ({ page }) => {
  await page.goto('/?map=svg');
  await expect(page.locator('.mapbox-workspace-active')).toBeVisible();
  await expect(page.locator('.mapbox-container')).toBeVisible();
  await expect(page.locator('.map-canvas')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '切换到基础地图' })).toHaveCount(0);
});
