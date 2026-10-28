import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { heatAreaColors } from '../src/claims-heat';

test.beforeEach(async ({ page }) => {
  await page.goto('/?map=svg');
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.locator('.map-canvas svg text').filter({ hasText: /^新疆$/ }).first()).toBeVisible();
});
test('home uses real SVG boundaries, no open drawer, national to district flow and numeric sort', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await mkdir('artifacts/screenshots', { recursive: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.locator('.map-canvas svg path').count()).toBeGreaterThan(30);
  await page.screenshot({ path: 'artifacts/screenshots/home-desktop.png', fullPage: true });
  // Exercise actual SVG map hit targets, not only the equivalent accessible list.
  await page.locator('.map-canvas svg text').filter({ hasText: /^新疆$/ }).click();
  await expect(page.getByRole('heading', { name: '新疆维吾尔自治区城市排行' })).toBeVisible();
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.locator('.map-canvas svg text').filter({ hasText: /^浙江$/ }).click();
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/province.png', fullPage: true });
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '杭州市区县排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/city.png', fullPage: true });
  await page.getByRole('button', { name: '查看西湖区', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '西湖区案件情况' })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  const amounts = (await page.locator('tbody tr td:last-child').allTextContents()).map(value => Number(value.replaceAll(',', '')));
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  await page.screenshot({ path: 'artifacts/screenshots/district.png', fullPage: true });
  await page.getByLabel('详情案件类型', { exact: true }).selectOption('意外医疗');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  for (const value of await page.locator('tbody tr td:nth-child(2)').allTextContents()) expect(value).toContain('意外医疗');
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();
  expect(errors).toEqual([]);
});
test('forecast follows province, city, district and return navigation while allowing manual selection', async ({ page }) => {
  const location = page.getByLabel('预报地区');
  const panel = page.locator('.forecast-panel');
  async function verifyForecast(code: string, action: () => Promise<unknown>) {
    const response = page.waitForResponse(r => r.url().endsWith(`/api/v1/weather?city=${code}`) && r.ok());
    await action();
    const data = await (await response).json();
    await expect(location).toHaveValue(code);
    await expect(panel.locator('.forecast-day')).toHaveCount(7);
    await expect(panel.locator('.forecast-day strong').first()).toHaveText(`${data.days[0].min}° / ${data.days[0].max}°`);
  }
  await verifyForecast('450000', () => page.locator('.map-canvas svg text').filter({ hasText: /^广西$/ }).click());
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await verifyForecast('330000', () => page.getByRole('button', { name: '查看浙江省', exact: true }).click());
  await verifyForecast('330100', () => page.getByRole('button', { name: '查看杭州市', exact: true }).click());
  await verifyForecast('330106', () => page.getByRole('button', { name: '查看西湖区', exact: true }).click());
  await page.getByRole('button', { name: '关闭案件详情' }).click();
  await page.screenshot({ path: 'artifacts/screenshots/forecast-district.png', fullPage: true });
  await verifyForecast('330000', () => page.getByRole('button', { name: '返回省级', exact: true }).click());
  await verifyForecast('450100', () => location.selectOption('450100'));
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await verifyForecast('110000', () => page.getByRole('button', { name: '查看北京市', exact: true }).click());
  await verifyForecast('110101', () => page.getByRole('button', { name: '查看东城区', exact: true }).click());
});

test('filters, municipality direct districts, weather switch and reset', async ({ page }) => {
  const initialBounds = await page.locator('.map-canvas svg path').first().boundingBox();
  await page.getByRole('button', { name: '放大地图', exact: true }).click();
  await expect.poll(async () => ((await page.locator('.map-canvas svg path').first().boundingBox())?.width ?? 0)).toBeGreaterThan(initialBounds!.width);
  await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
  await expect.poll(async () => Math.abs(((await page.locator('.map-canvas svg path').first().boundingBox())?.width ?? Infinity) - initialBounds!.width)).toBeLessThan(1);
  await page.getByRole('button', { name: '案件数量', exact: true }).click();
  await expect(page.getByRole('button', { name: '案件数量', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '筛选与搜索', exact: true }).click();
  await page.getByLabel('统计周期', { exact: true }).selectOption('7');
  await page.getByLabel('案件类型', { exact: true }).selectOption('行程延误');
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.getByLabel('显示天气预警图层').uncheck();
  await expect(page.getByLabel('显示天气预警图层')).not.toBeChecked();
  await page.getByLabel('显示理赔热力图层').uncheck();
  await expect.poll(async () => page.locator('.map-canvas svg path').evaluateAll((paths, colors: string[]) => paths.every(path =>
    !colors.includes(path.getAttribute('fill')?.toLowerCase() || '')
  ), heatAreaColors)).toBeTruthy();
  await page.getByLabel('显示理赔热力图层').check();
  await expect.poll(async () => page.locator('.map-canvas svg path').evaluateAll((paths, colors: string[]) => paths.some(path =>
    colors.includes(path.getAttribute('fill')?.toLowerCase() || '')
  ), heatAreaColors)).toBeTruthy();
  await page.getByRole('button', { name: '查看北京市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '北京市区县排行' })).toBeVisible();
  await expect(page.getByRole('button', { name: '查看东城区', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /天气预警/ }).click();
  await expect(page.getByLabel('显示天气预警图层')).toBeChecked();
  await expect(page.getByText('当前区域暂无演示预警')).toBeVisible();
  await page.getByRole('button', { name: '筛选与搜索', exact: true }).click();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.getByLabel('统计周期', { exact: true })).toHaveValue('30');
  await expect(page.getByLabel('案件类型', { exact: true })).toHaveValue('all');
});
test('390px mobile, search to district, dialog focus and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: 'artifacts/screenshots/home-mobile.png', fullPage: true });
  await page.getByRole('button', { name: '搜索目的地', exact: true }).click();
  await page.getByLabel('搜索省市区县').fill('西湖区');
  await page.locator('.search-results button').filter({ hasText: '浙江省' }).click();
  await expect(page.getByRole('dialog', { name: '西湖区案件情况' })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: 'artifacts/screenshots/district-mobile.png', fullPage: true });
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBeTruthy();
  await page.getByRole('button', { name: '关闭案件详情' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('rapid navigation, empty data, unknown lower boundary, API error and retry', async ({ page }) => {
  await page.getByRole('button', { name: '查看浙江省', exact: true }).click();
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click();
  await page.getByRole('button', { name: '查看北京市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '北京市区县排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看东城区', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '筛选与搜索', exact: true }).click();
  await page.getByLabel('统计周期', { exact: true }).selectOption('custom');
  await page.getByLabel('开始日期', { exact: true }).fill('2000-01-01');
  await page.getByLabel('结束日期', { exact: true }).fill('2000-01-02');
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.locator('.ranking-list').getByText('暂无演示案件').first()).toBeVisible();
  await page.getByRole('button', { name: '查看东城区', exact: true }).click();
  await expect(page.getByText('当前筛选条件下暂无演示案件')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '搜索目的地', exact: true }).click();
  await page.getByLabel('搜索省市区县').fill('东莞市');
  await page.locator('.search-results button').filter({ hasText: '东莞市' }).click();
  await expect(page.getByText('当前地区暂无下一级区划资源，可返回上一级查看。')).toBeVisible();
  await page.getByRole('button', { name: '返回省级' }).click();
  await page.route('**/api/v1/risk/summary?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"演示测试：暂时不可用"}' }));
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await expect(page.getByText('演示测试：暂时不可用').first()).toBeVisible();
  await page.unroute('**/api/v1/risk/summary?**');
  await page.getByRole('button', { name: '重新加载', exact: true }).first().click();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.locator('.map-canvas svg')).toBeVisible();
});

test('map hover keeps ranking auto-scroll and renders every national region label without a tooltip', async ({ page }) => {
  await expect(page.locator('.map-canvas svg text')).toHaveCount(34);
  await expect(page.locator('.map-canvas svg text').filter({ hasText: /^浙江$/ })).toBeVisible();
  await expect(page.locator('.map-canvas svg text').filter({ hasText: /^河北$/ })).toBeVisible();
  await page.locator('.map-canvas svg text').filter({ hasText: /^新疆$/ }).hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveCount(0);
  const ranking = page.locator('.ranking-item[data-region-code="650000"]');
  await expect(ranking).toHaveClass(/is-active/);
  await expect.poll(() => page.locator('.ranking-list').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await page.screenshot({ path: 'artifacts/screenshots/region-hover.png', fullPage: true });
  await page.getByLabel('显示天气预警图层').uncheck();
  await page.locator('.map-canvas svg text').filter({ hasText: /^新疆$/ }).hover();
  await expect(tooltip).toHaveCount(0);
});

test('icon-only weather overlay fades, opens trends, locates regions and follows zoom', async ({ page }) => {
  test.skip(true, '当前地图使用 SVG 天气底色与侧栏预警，不再显示地图天气图标。');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const overlay = page.getByTestId('weather-overlay');
  await expect(overlay.locator('.weather-marker')).toHaveCount(7);
  await expect(overlay.locator('[data-marker-id^="province:"]')).toHaveCount(7);
  await expect(overlay.locator('button')).toHaveCount(7);
  await expect(overlay).toHaveText('');
  await page.getByRole('button', { name: /^浙江省未来7天天气风险/ }).click();
  const drawer = page.getByRole('dialog', { name: '浙江省未来7天天气风险' });
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.risk-calendar-day')).toHaveCount(7);
  await expect(drawer).toContainText('最长连续');
  await expect(drawer).toContainText('非官方预警');
  await page.screenshot({ path: 'artifacts/screenshots/weather-drawer.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.getByLabel('显示天气预警图层').uncheck();
  await expect(overlay).toHaveCSS('opacity', '0');
  await expect(overlay.locator('button').first()).toBeDisabled();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await page.getByLabel('显示天气预警图层').check();
  await expect(overlay).toHaveCSS('opacity', '1');
  await page.getByRole('button', { name: /^浙江省未来7天天气风险/ }).click();
  await drawer.getByRole('button', { name: '定位到该区域' }).click();
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '杭州市区县排行' })).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  const stage = page.locator('.map-canvas');
  await expect(stage.locator('svg path').first()).toBeVisible();
  const beforeWheel = await page.locator('.map-canvas svg path').first().boundingBox();
  await stage.hover();
  await page.mouse.wheel(0, -900);
  await expect.poll(async () => (await page.locator('.map-canvas svg path').first().boundingBox())?.width ?? 0).toBeGreaterThan(beforeWheel!.width);
  await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
  await expect(overlay.locator('.weather-marker-main').first()).toBeVisible();
  await expect(overlay).toHaveText('');
  await page.screenshot({ path: 'artifacts/screenshots/weather-icons.png', fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('resize fits the map and weather failure degrades without hiding claims', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 850 });
  await expect.poll(async () => {
    const canvas = await page.locator('.map-canvas').boundingBox();
    const svg = await page.locator('.map-canvas > div > svg').boundingBox();
    return canvas && svg ? Math.abs(canvas.width - svg.width) + Math.abs(canvas.height - svg.height) : Infinity;
  }).toBeLessThan(2);
  await page.route('**/api/v1/weather', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"天气暂不可用"}' }));
  await page.reload();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.locator('.ranking-item').first()).toBeVisible();
  await page.locator('.map-canvas svg text').filter({ hasText: /^新疆$/ }).hover();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.getByTestId('weather-overlay').locator('.weather-marker')).toHaveCount(0);
});

test('map zoom and drag keep the national map usable; inset remains accessible on mobile', async ({ page }) => {
  const mapPath = page.locator('.map-canvas svg path').first();
  const initial = await mapPath.boundingBox();
  expect(initial).not.toBeNull();
  await page.getByRole('button', { name: '放大地图', exact: true }).click();
  await expect.poll(async () => (await mapPath.boundingBox())?.width ?? 0).toBeGreaterThan(initial!.width);
  const canvas = (await page.locator('.map-canvas').boundingBox())!;
  const beforeDrag = await mapPath.boundingBox();
  await page.mouse.move(canvas.x + canvas.width * .35, canvas.y + canvas.height * .35);
  await page.mouse.down(); await page.mouse.move(canvas.x + canvas.width * .35 + 45, canvas.y + canvas.height * .35 + 25, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.abs(((await mapPath.boundingBox())?.x ?? beforeDrag!.x) - beforeDrag!.x)).toBeGreaterThan(0);
  await page.getByRole('button', { name: '查看海南省及南海诸岛' }).click();
  await expect(page.getByRole('heading', { name: '海南省城市排行' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
