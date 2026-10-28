import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import type { AMapMap, Layer } from '../src/amap-loader';

test('live AMap pilot renders national, Zhejiang and Hangzhou', async ({ page }) => {
  test.skip(process.env.AMAP_LIVE !== '1', 'Requires local AMap credentials and network access.');
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message.replace(/[a-f0-9]{32}/gi, '[redacted]')));
  // Expose the real SDK only in this test to project an interior point for a physical mouse click.
  await page.route('**/src/LocaMapView.tsx*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('runtime.current = {', 'window.__locaLive = runtime.current = {') });
  });
  const mapPixels = async () => {
    const png = await page.locator('.loca-map-canvas').screenshot();
    return page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!; context.drawImage(bitmap, 0, 0); bitmap.close();
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let blue = 0;
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 2] > 160 && pixels[i + 2] - pixels[i] > 50 && pixels[i + 1] > 60) blue++;
      return blue;
    }, [...png]);
  };
  await mkdir('artifacts/screenshots', { recursive: true });
  await page.goto('http://127.0.0.1:5174/?map=svg');
  await page.getByRole('button', { name: 'Loca 2.0 验证', exact: true }).click();
  await expect(page.locator('.map-status')).toHaveCount(0, { timeout: 40000 });
  await expect(page.locator('.amap-logo')).toBeVisible();
  await expect.poll(mapPixels, { timeout: 20000 }).toBeGreaterThan(5000);
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'artifacts/screenshots/loca-national-desktop.png' });
  expect(errors).toEqual([]);
  const pick = await page.evaluate(() => {
    const { map, polygon } = (window as unknown as { __locaLive: { map: AMapMap; polygon: Layer } }).__locaLive;
    const pixel = map.lngLatToContainer([120.109913, 29.181466]);
    return { x: pixel.getX(), y: pixel.getY(), code: polygon.queryFeature([pixel.getX(), pixel.getY()])?.properties?.adcode };
  });
  expect(String(pick.code)).toBe('330000');
  const box = await page.locator('.loca-map-canvas').boundingBox();
  await page.mouse.click(box!.x + pick.x, box!.y + pick.y, { delay: 100 });
  await expect(page.getByRole('heading', { name: '浙江省理赔分布' })).toBeVisible();
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('button', { name: '全国', exact: true }).click();
  for (const [name, file] of [['浙江省', 'zhejiang'], ['杭州市', 'hangzhou']]) {
    await page.getByRole('button', { name: `查看${name}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: `${name}理赔分布` })).toBeVisible();
    await expect(page.locator('.map-status')).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(await mapPixels()).toBeGreaterThan(5000);
    await page.screenshot({ path: `artifacts/screenshots/loca-${file}-desktop.png` });
  }
  await page.getByRole('button', { name: '查看西湖区', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '西湖区案件情况' })).toBeVisible();
  await page.getByRole('button', { name: '关闭案件详情' }).click();
  await page.getByRole('button', { name: '案件数量', exact: true }).click();
  await page.getByLabel('显示天气预警图层').uncheck();
  await page.getByRole('button', { name: '现有效果', exact: true }).click();
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  await expect(page.getByRole('heading', { name: '杭州市理赔分布' })).toBeVisible();
  await page.getByRole('button', { name: 'Loca 2.0 验证', exact: true }).click();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '案件数量', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('显示天气预警图层')).not.toBeChecked();
  await page.getByLabel('显示天气预警图层').check();
  const marker = page.locator('.weather-marker').first();
  await expect(marker).toBeVisible();
  const before = await marker.getAttribute('style');
  await page.getByRole('button', { name: '放大地图', exact: true }).click();
  await expect.poll(() => marker.getAttribute('style')).not.toBe(before);
  await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1500);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  expect(await mapPixels()).toBeGreaterThan(5000);
  await page.screenshot({ path: 'artifacts/screenshots/loca-hangzhou-mobile.png' });
  await page.getByRole('navigation', { name: '地图层级' }).getByRole('button', { name: '全国', exact: true }).click();
  await expect(page.locator('.map-status')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(await mapPixels()).toBeGreaterThan(5000);
  await page.screenshot({ path: 'artifacts/screenshots/loca-national-mobile.png' });
  expect(errors).toEqual([]);
});
