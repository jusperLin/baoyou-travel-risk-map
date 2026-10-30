import { test, expect } from '@playwright/test';

test('clicking claims heat switches off weather mode', async ({ page }) => {
  await page.goto('/?map=svg');
  await expect(page.locator('.map-canvas svg')).toBeVisible();
  const claims = page.getByLabel('显示理赔热力图层');
  const weather = page.getByLabel('显示天气预警图层');
  await expect(weather).toBeChecked();
  await expect(claims).not.toBeChecked();
  await expect(claims).toBeEnabled();
  await claims.check();
  await expect(claims).toBeChecked();
  await expect(weather).not.toBeChecked();
  await expect(page.getByLabel('天气底色图例')).toHaveCount(0);
});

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

test('map controls and claims drawer are mutually exclusive on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const controls = page.locator('#mapbox-controls-popover');
  const claims = page.locator('.mapbox-claims-drawer');

  await page.getByRole('button', { name: '地图控制' }).click();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
  await expect(claims).toHaveAttribute('data-open', 'true');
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
  await page.getByRole('button', { name: '关闭地图控制' }).click();
  await expect(controls).toHaveAttribute('data-open', 'false');
});
