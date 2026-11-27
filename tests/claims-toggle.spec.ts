import { test, expect } from '@playwright/test';

test('map controls and claims drawer are mutually exclusive and closable', async ({ page }) => {
  await page.goto('/');
  const controls = page.locator('#mapbox-controls-popover');
  const claims = page.locator('.mapbox-claims-drawer');

  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
  await expect(claims).toHaveAttribute('data-open', 'true');
  await expect(claims).toHaveCSS('transform', 'none');
  const claimsBox = await claims.boundingBox();
  const claimsBackground = await claims.evaluate(node => getComputedStyle(node).backgroundColor);
  await page.getByRole('button', { name: '关闭理赔面板' }).click();
  await expect(claims).toHaveAttribute('data-open', 'false');

  await page.getByRole('button', { name: '理赔数据' }).click();
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(claims).toHaveAttribute('data-open', 'false');
  await expect(controls).toHaveAttribute('data-open', 'true');
  await expect(controls).toHaveCSS('transform', 'none');
  const controlsBox = await controls.boundingBox();
  const controlsBackground = await controls.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(controlsBox).toEqual(claimsBox);
  expect(controlsBackground).toBe(claimsBackground);
  const [controlRadius, claimsRadius] = await Promise.all([
    controls.evaluate(node => getComputedStyle(node).borderRadius),
    claims.evaluate(node => getComputedStyle(node).borderRadius),
  ]);
  expect(controlRadius).toBe(claimsRadius);
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');

  const weather = page.locator('.mapbox-weather-drawer');
  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('button', { name: '天气 API' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
  await expect(weather).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '关闭天气面板' }).click();
  await expect(weather).toHaveAttribute('data-open', 'false');

  await page.getByRole('button', { name: '天气 API' }).click();
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(weather).toHaveAttribute('data-open', 'false');
  await expect(controls).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '关闭地图控制' }).click();
});

test('top navigation switches the active heat layer with each data drawer', async ({ page }) => {
  await page.goto('/');
  const controls = page.locator('#mapbox-controls-popover');
  const weather = page.locator('.mapbox-weather-drawer');
  const claims = page.locator('.mapbox-claims-drawer');
  const notice = page.locator('.mapbox-notice-drawer');

  await page.getByRole('button', { name: '天气 API' }).click();
  await expect(weather).toHaveAttribute('data-open', 'true');
  await expect(claims).toHaveAttribute('data-open', 'false');
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(weather).toHaveAttribute('data-open', 'false');
  await expect(controls).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('switch', { name: '显示天气风险图层' })).toBeChecked();
  await expect(page.getByRole('switch', { name: '显示理赔热力图层' })).not.toBeChecked();

  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(weather).toHaveAttribute('data-open', 'false');
  await expect(claims).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(claims).toHaveAttribute('data-open', 'false');
  await expect(controls).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('switch', { name: '显示理赔热力图层' })).toBeChecked();
  await expect(page.getByRole('switch', { name: '显示天气风险图层' })).not.toBeChecked();

  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await page.getByRole('button', { name: '资讯与公告' }).click();
  await expect(notice).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '天气 API' }).click();
  await expect(notice).toHaveAttribute('data-open', 'false');
  await expect(weather).toHaveAttribute('data-open', 'true');
});

test('map controls and claims drawer are mutually exclusive on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const controls = page.locator('#mapbox-controls-popover');
  const claims = page.locator('.mapbox-claims-drawer');

  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
  await expect(claims).toHaveAttribute('data-open', 'true');
  await page.getByRole('button', { name: '关闭理赔面板' }).click();
  await expect(claims).toHaveAttribute('data-open', 'false');

  await page.getByRole('button', { name: '理赔数据' }).click();
  await page.getByRole('button', { name: '地图控制' }).click();
  await expect(claims).toHaveAttribute('data-open', 'false');
  await expect(controls).toHaveAttribute('data-open', 'true');
  await expect(controls).toHaveCSS('transform', 'none');
  const controlsBox = await controls.boundingBox();
  expect(controlsBox).not.toBeNull();
  expect(controlsBox!.x).toBeGreaterThanOrEqual(0);
  expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
});
