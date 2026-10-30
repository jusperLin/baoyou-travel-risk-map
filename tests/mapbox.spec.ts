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

test('Mapbox stays light with a saved dark preference and a dark system theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('travel-risk-map-theme-mode', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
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

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?map=svg');
  const svgStage = page.locator('.map-stage');
  const svgBackground = await svgStage.evaluate(element => {
    const style = getComputedStyle(element);
    return [style.backgroundColor, style.backgroundImage];
  });
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await svgStage.evaluate(element => {
    const style = getComputedStyle(element);
    return [style.backgroundColor, style.backgroundImage];
  })).toEqual(svgBackground);
});

test('Mapbox language button switches to Chinese and back', async ({ page }) => {
  const tokenConfigured = await hasMapboxToken();
  await page.goto('/');
  if (tokenConfigured) {
    await expect(page.getByTestId('mapbox-map')).toBeVisible();
    await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0, { timeout: 30000 });
  }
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

test('Mapbox rotation can be paused and resumed', async ({ page }) => {
  await page.goto('/');
  const pauseButton = page.getByRole('button', { name: '暂停地球旋转' });
  await expect(pauseButton).toHaveAttribute('aria-pressed', 'false');
  await pauseButton.click();
  const resumeButton = page.getByRole('button', { name: '恢复地球旋转' });
  await expect(resumeButton).toHaveAttribute('aria-pressed', 'true');
  await resumeButton.click();
  await expect(page.getByRole('button', { name: '暂停地球旋转' })).toHaveAttribute('aria-pressed', 'false');

  await page.goto('/?map=svg');
  await expect(page.getByRole('button', { name: /地球旋转/ })).toHaveCount(0);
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
  const tokenConfigured = await hasMapboxToken();
  await page.goto('/');
  if (tokenConfigured) {
    await expect(page.getByTestId('mapbox-map')).toBeVisible();
    await expect(page.locator('.mapbox-container .map-status')).toHaveCount(0, { timeout: 30000 });
  }
  else await expect(page.getByRole('alert')).toContainText('VITE_MAPBOX_ACCESS_TOKEN');

  await expect(page.locator('.site-header')).toHaveCount(0);
  await expect(page.locator('.mapbox-topbar')).toBeVisible();
  const logo = page.getByRole('img', { name: '保游网' });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', '/brand/baoyou-logo-ai-transparent.png');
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
  const weatherLayer = page.getByRole('switch', { name: '显示天气预警图层' });
  await expect(weatherLayer).toBeChecked();
  await claimsHeat.click();
  await expect(claimsHeat).toBeChecked();
  await expect(weatherLayer).not.toBeChecked();
  await page.getByRole('button', { name: '关闭地图控制' }).click();

  await page.getByRole('button', { name: '天气 API' }).click();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('heading', { name: '天气 API' })).toBeVisible();
  await expect(page.locator('.mapbox-forecast-block .forecast-day')).toHaveCount(7);
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-weather-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.locator('.mapbox-claims-drawer')).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();
  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('switch', { name: '显示天气预警图层' }).click();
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
  await expect(hierarchy).toContainText('杭州市');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: 'artifacts/screenshots/mapbox-preview-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.getByRole('heading', { name: '杭州市区县排行' })).toBeVisible();
  await hierarchy.getByRole('tab', { name: '浙江省', exact: true }).click();
  await expect(hierarchy.locator('.t-tab[aria-selected="true"]')).toHaveText('浙江省');
  await expect(hierarchy).not.toContainText('杭州市');
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await page.getByRole('button', { name: '理赔数据' }).click();

  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('button', { name: '切换到基础地图' }).click();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect(page.locator('.site-header')).toHaveCount(0);
  await page.getByRole('button', { name: '切换到 Mapbox 全球地球' }).click();
  if (tokenConfigured) await expect(page.getByTestId('mapbox-map')).toBeVisible();
  else await expect(page.getByRole('alert')).toContainText('VITE_MAPBOX_ACCESS_TOKEN');
});
