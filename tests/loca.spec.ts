import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('A/B preserves filters and region when the Loca SDK is unavailable', async ({ page }) => {
  test.skip(true, '当前应用未公开 Loca A/B 切换入口。');
  await page.route('**/src/amap-loader.ts*', route => route.fulfill({ contentType: 'text/javascript', body: "export async function loadLocaSdk() { throw new Error('尚未配置高德 Web 端 Key 和安全密钥，暂时无法展示高德地图。'); }" }));
  await page.goto('/?map=svg');
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await page.getByRole('button', { name: '查看浙江省', exact: true }).click();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.getByRole('button', { name: '案件数量', exact: true }).click();
  await page.getByLabel('显示天气预警图层').uncheck();
  await page.getByRole('button', { name: 'Loca 2.0 验证', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('尚未配置高德');
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click();
  await expect(page.getByRole('heading', { name: '杭州市区县排行' })).toBeVisible();
  await page.getByRole('button', { name: '现有效果', exact: true }).click();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '案件数量', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('显示天气预警图层')).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('mocked SDK contract: first draw, national to Hangzhou, hover, filters and resource cleanup', async ({ page }) => {
  test.skip(true, '当前应用未公开 Loca A/B 切换入口。');
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const fixture = await readFile('tests/loca-sdk.fixture.js', 'utf8');
  await page.route('**/src/amap-loader.ts*', route => route.fulfill({ contentType: 'text/javascript', body: fixture }));
  await page.goto('/?map=svg');
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await page.getByRole('button', { name: 'Loca 2.0 验证', exact: true }).click();
  await expect(page.locator('.map-status')).toHaveCount(0);
  const snapshot = () => page.evaluate(() => {
    const state = (window as unknown as { __locaTest: { maps: { fitCalls: number }[]; layers: { source?: { data: { features: { properties: { adcode?: number } }[] } }; style?: unknown; visible?: boolean }[]; sources: { disposed: boolean }[]; destroyed: number; renders: number } }).__locaTest;
    return { mapCount: state.maps.length, fitCalls: state.maps.at(-1)?.fitCalls, codes: state.layers.at(-2)?.source?.data.features.map(f => String(f.properties.adcode)), visible: state.layers.at(-2)?.visible, activeSources: state.sources.filter(s => !s.disposed).length, destroyed: state.destroyed, renders: state.renders };
  });
  await expect.poll(async () => (await snapshot()).codes).toContain('330000');
  expect((await snapshot()).visible).toBe(true);
  // Relative zoom=1 at the national camera must retain one weather node per affected province.
  await expect(page.locator('[data-marker-id="province:330000"]')).toBeVisible();
  const canvas = page.locator('.loca-map-canvas');
  await canvas.hover({ position: { x: 100, y: 100 } });
  await expect(page.locator('[data-region-code="330000"].ranking-item')).toHaveClass(/is-active/);
  await canvas.click({ position: { x: 100, y: 100 } });
  await expect(page.getByRole('heading', { name: '浙江省城市排行' })).toBeVisible();
  await expect.poll(async () => (await snapshot()).codes).toContain('330100');
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click();
  await expect.poll(async () => (await snapshot()).codes).toContain('330106');
  await expect(page.locator('.map-status')).toHaveCount(0);
  const before = await snapshot();
  await page.getByRole('button', { name: '案件数量', exact: true }).click();
  await expect(page.getByRole('button', { name: '案件数量', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await snapshot()).renders).toBeGreaterThan(before.renders);
  expect((await snapshot()).fitCalls).toBe(before.fitCalls);
  expect((await snapshot()).mapCount).toBe(1);
  expect((await snapshot()).activeSources).toBe(2);
  await page.getByRole('button', { name: '查看西湖区', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '西湖区案件情况' })).toBeVisible();
  await page.getByRole('button', { name: '关闭案件详情' }).click();
  await page.getByRole('button', { name: '现有效果', exact: true }).click();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  expect((await snapshot()).destroyed).toBe(1);
  expect((await snapshot()).activeSources).toBe(0);
  expect(errors).toEqual([]);
});
