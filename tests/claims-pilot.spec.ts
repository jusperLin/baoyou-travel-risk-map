import { test, expect } from '@playwright/test';

test.skip(!process.env.CLAIMS_PILOT_URL, '仅在本机已启动真实理赔验证服务时运行');

test('claim details display CaseTime without changing the closed-date statistics range', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/v1/meta?**', async route => {
    const response = await route.fetch();
    const meta = await response.json();
    meta.dataset = { ...meta.dataset, mode: 'pilot', dateBasis: 'closed', version: 'ui-fixture', previewOnly: true };
    await route.fulfill({ response, json: meta });
  });
  await page.route('**/api/v1/risk/claims?**', route => route.fulfill({ json: {
    items: [
      { id: 'fixture', type: '身故', activityType: '登山', occurredOn: '2025-05-06T00:00:00+08:00', paidFen: 200 },
      { id: 'missing-case-time', type: '意外医疗', activityType: '徒步', closedOn: '2025-05-07', paidFen: 100 },
    ],
    total: 2, page: 1, pageSize: 8, totalPaidFen: 300, updatedAt: '2026-11-20T00:00:00+08:00',
  } }));
  const pilotUrl = new URL(process.env.CLAIMS_PILOT_URL!);
  await page.goto(pilotUrl.toString());
  await expect(page.getByText('本机预览：当前显示最新接入的暂存批次，尚未审核发布，不代表线上数据。')).toBeVisible();
  await expect(page.getByLabel('Beta 版，仅供本机预览；最新接入批次尚未审核或发布。')).toBeVisible();
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.locator('.mapbox-container')).toBeVisible();
  await expect(page.getByLabel('理赔数据口径与覆盖')).toHaveCount(0);
  await expect(page.getByText('理赔金额', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('预估+实际金额合计', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/claims-pilot-national.png', fullPage: true });
  await page.getByRole('button', { name: '查看浙江省', exact: true }).click();
  await page.getByRole('button', { name: '查看杭州市', exact: true }).click();
  await page.getByRole('button', { name: '关闭杭州市报案明细' }).click();
  await expect(page.getByRole('navigation', { name: '地图层级' })).not.toContainText('杭州市');
  await page.getByRole('button', { name: '查看浙江省报案明细', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('tbody tr').first()).toBeVisible();
  await expect(dialog.getByRole('columnheader', { name: '出险日期', exact: true })).toBeVisible();
  await expect(dialog.locator('.table-description')).toContainText('按结案日期');
  await expect(dialog.locator('.scope-note')).toHaveText('案件明细（最多展示最近一年，可按时间筛选缩小范围）');
  await expect(dialog.locator('.scope-note')).toHaveCSS('white-space', 'nowrap');
  await expect(dialog.locator('tbody tr').first().locator('td').first()).toHaveText(/^\d{4}\/\d{2}\/\d{2}$/);
  await expect(dialog.locator('tbody tr').nth(1).locator('td').first()).toHaveText('接口未提供');
  const amounts = (await dialog.locator('tbody tr td:last-child').allTextContents()).map(value => Number(value.replaceAll(',', '')));
  expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  await page.keyboard.press('Escape');
  await page.screenshot({ path: 'artifacts/screenshots/claims-pilot-province.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('理赔数据口径与覆盖')).toHaveCount(0);
  expect((await page.locator('.ranking-list').boundingBox())!.height).toBeGreaterThanOrEqual(250);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: 'artifacts/screenshots/claims-pilot-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});
