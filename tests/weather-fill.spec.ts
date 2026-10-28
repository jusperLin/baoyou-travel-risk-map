import { test, expect, type Page } from '@playwright/test';
import { createDemoWeather, registry } from '../server/data';
import { heatAreaColors } from '../src/claims-heat';

const palette = { red: '#f28b91', orange: '#f8b263', yellow: '#f5d76e', blue: '#8cbff1', empty: '#171b22' };
const area = (page: Page, color: string) => page.locator(`.map-canvas svg path[fill="${color}"]`);
async function ready(page: Page) {
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
}

test('weather fill aggregates by administrative level, keeps severity on hover and restores claims', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const weather = createDemoWeather();
  const districts = registry.districts.filter(d => d.cityCode === '330100').slice(0, 4);
  const levels = ['红色', '橙色', '黄色', '蓝色'] as const;
  weather.warnings = districts.map((district, i) => ({ ...weather.warnings[0],
    id: `fill-${i}`, districtCode: district.adcode, districtName: district.name,
    location: district.center, level: levels[i], riskDates: weather.riskWindow,
    expiresAt: `${weather.riskWindow[6]}T23:59:59+08:00`,
  }));
  // Expired and out-of-window risks must not add color to another province.
  weather.warnings.push({ ...weather.warnings[0], id: 'expired', provinceCode: '110000', cityCode: '110000', districtCode: '110101', expiresAt: '2000-01-01T00:00:00+08:00' });
  weather.warnings.push({ ...weather.warnings[0], id: 'outside', provinceCode: '110000', cityCode: '110000', districtCode: '110101', riskDates: ['2099-01-01'] });
  await page.route('**/api/v1/weather', route => route.fulfill({ json: weather }));
  await page.goto('/?map=svg'); await ready(page);
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
  await expect(area(page, palette.red).first()).toBeVisible();
  for (const color of [palette.orange, palette.yellow, palette.blue]) await expect(area(page, color)).toHaveCount(0);
  await expect(page.locator('.weather-marker')).toHaveCount(0);
  await expect(page.getByLabel('显示理赔热力图层')).toBeEnabled();
  const redCount = await area(page, palette.red).count();
  await page.locator('.map-canvas svg text').filter({ hasText: /^浙江$/ }).hover();
  await expect(area(page, palette.red)).toHaveCount(redCount);
  await page.getByRole('button', { name: '案件数量', exact: true }).click(); await ready(page);
  await expect(area(page, palette.red)).toHaveCount(redCount);
  await page.getByRole('button', { name: '查看浙江省', exact: true }).click(); await ready(page);
  await expect(area(page, palette.red).first()).toBeVisible();
  await expect(area(page, palette.blue)).toHaveCount(0);
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click(); await ready(page);
  for (const color of Object.values(palette)) await expect(area(page, color).first()).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/weather-fill-districts.png', fullPage: true });
  await page.getByLabel('显示天气预警图层').uncheck();
  await expect(area(page, palette.red)).toHaveCount(0);
  await expect(page.getByLabel('显示理赔热力图层')).toBeEnabled();
  await expect(page.getByLabel('显示理赔热力图层')).toBeChecked();
  await page.getByLabel('显示天气预警图层').check();
  await expect(area(page, palette.red).first()).toBeVisible();
  await page.getByRole('tab', { name: /天气预警/ }).click();
  await page.locator('.warning-card').first().click();
  const drawer = page.getByRole('dialog', { name: '杭州市未来7天天气风险' });
  await expect(drawer.locator('.risk-calendar-day')).toHaveCount(7);
  await page.getByRole('button', { name: '关闭天气详情' }).click();
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('tab', { name: '全国', exact: true }).click(); await ready(page);
  await page.getByLabel('显示天气预警图层').uncheck();
  await expect.poll(async () => page.locator('.map-canvas svg path').evaluateAll((paths, colors: string[]) => paths.some(path =>
    colors.includes(path.getAttribute('fill')?.toLowerCase() || '')
  ), heatAreaColors)).toBeTruthy();
  expect(errors).toEqual([]);
});

test('national weather fill stays visible through zoom and on mobile without adding calendars', async ({ page }) => {
  await page.goto('/?map=svg'); await ready(page);
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/weather-fill-national.png', fullPage: true });
  const redCount = await area(page, palette.red).count();
  await page.getByRole('button', { name: '放大地图', exact: true }).click();
  await expect(area(page, palette.red)).toHaveCount(redCount);
  await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await expect(page.locator('.forecast-panel .forecast-day')).toHaveCount(7);
  await expect(page.locator('.weather-marker')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/weather-fill-mobile.png', fullPage: true });
});

test('unavailable or stale weather restores claims; weather fill renders without a legend', async ({ page }) => {
  const weather = createDemoWeather();
  await page.route('**/api/v1/weather', route => route.fulfill({ status: 503, json: { error: '天气暂不可用' } }));
  await page.goto('/?map=svg'); await ready(page);
  await expect(page.locator('.heat-legend')).toContainText('天气暂不可用');
  await expect.poll(async () => page.locator('.map-canvas svg path').evaluateAll((paths, colors: string[]) => paths.some(path =>
    colors.includes(path.getAttribute('fill')?.toLowerCase() || '')
  ), heatAreaColors)).toBeTruthy();
  await expect(area(page, palette.red)).toHaveCount(0);
  await page.unroute('**/api/v1/weather');
  await page.route('**/api/v1/weather', route => route.fulfill({ json: { ...weather, stale: true } }));
  await page.reload(); await ready(page);
  await expect(page.locator('.heat-legend')).toContainText('天气数据已过期');
  await expect.poll(async () => page.locator('.map-canvas svg path').evaluateAll((paths, colors: string[]) => paths.some(path =>
    colors.includes(path.getAttribute('fill')?.toLowerCase() || '')
  ), heatAreaColors)).toBeTruthy();
  await page.unroute('**/api/v1/weather');
  await page.route('**/api/v1/weather', route => route.fulfill({ json: { ...weather, warnings: [] } }));
  await page.reload(); await ready(page);
  await expect(area(page, palette.empty).first()).toBeVisible();
  await expect(area(page, palette.red)).toHaveCount(0);
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
});
