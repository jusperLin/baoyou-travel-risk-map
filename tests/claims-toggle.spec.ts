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
