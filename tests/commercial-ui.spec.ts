import { test, expect } from '@playwright/test';

test('commercial UI hides details/weather and keeps queries at the fixed nationwide province scope', async ({ page }) => {
  const forbiddenRequests: string[] = [];
  const summaryRequests: string[] = [];
  page.on('request', request => {
    if (/\/api\/v1\/(?:weather|risk\/claims)(?:\?|$)/.test(request.url())) forbiddenRequests.push(request.url());
    if (/\/api\/v1\/risk\/summary\?/.test(request.url())) summaryRequests.push(request.url());
  });
  await page.route('**/api/v1/meta', async route => {
    const response = await route.fetch();
    const meta = await response.json();
    await route.fulfill({ response, json: {
      ...meta,
      mode: 'commercial',
      features: { claimsDetails: false, weather: false, amountMetric: false },
      dataset: undefined,
      dataInfo: { version: 'test', importedAt: '2026-10-01T00:00:00.000Z', earliestDate: '2026-01-01', dateBasis: 'reported', amountBasis: 'source-unconfirmed' },
    } });
  });
  await page.route('**/api/v1/risk/summary?**', route => route.fulfill({ json: {
    regions: [{ adcode: '330000', name: '浙江省', provinceCode: '330000', parentCode: '100000', level: 'province', center: [120.15, 30.28], count: null, suppressed: true }],
    totalCount: null, totalPaidFen: undefined, coveredDistricts: 0, totalDeniedCount: 0, totalExposure: 0, accidentRate: null,
    updatedAt: '2026-10-01T00:00:00.000Z', source: 'test', start: '2026-01-01', end: '2026-10-01', type: 'all',
    disclosure: { totalCountSuppressed: true, amounts: 'withheld' },
  } }));

  await page.goto('/?map=svg');
  await expect(page.getByText('受限', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('tab', { name: '天气预警' })).toHaveCount(0);
  await expect(page.getByText('未来 7 天天气', { exact: true })).toHaveCount(0);
  await expect(page.getByText('查看本级脱敏明细')).toHaveCount(0);
  await expect(page.getByText('理赔金额', { exact: true })).toHaveCount(0);
  await expect(page.getByText('全国省级汇总 · 固定报案期间')).toBeVisible();
  await expect(page.getByRole('button', { name: '筛选与搜索' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看浙江省' })).toBeDisabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(forbiddenRequests).toEqual([]);
  expect(summaryRequests.length).toBeGreaterThan(0);
  expect(summaryRequests.every(url => !/[?&](province|city|district)=/.test(url))).toBe(true);
  expect(summaryRequests.every(url => /[?&]type=all(?:&|$)/.test(url))).toBe(true);
});
