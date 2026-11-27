import { test, expect } from '@playwright/test';

test('commercial UI hides details/weather and keeps queries at the fixed nationwide province scope', async ({ page }) => {
  const forbiddenRequests: string[] = [];
  const summaryRequests: string[] = [];
  page.on('request', request => {
    if (/\/api\/v1\/(?:weather|risk\/claims)(?:\?|$)/.test(request.url())) forbiddenRequests.push(request.url());
    if (/\/api\/v1\/risk\/summary\?/.test(request.url())) summaryRequests.push(request.url());
  });
  await page.route('**/api/v1/meta**', async route => {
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

  await page.goto('/');
  await expect(page.locator('.mapbox-claims-drawer .ranking-item').first()).toContainText('样本量受限');
  await expect(page.getByRole('tab', { name: '天气预警' })).toHaveCount(0);
  await expect(page.getByText('未来 7 天天气', { exact: true })).toHaveCount(0);
  await expect(page.getByText('查看本级脱敏明细')).toHaveCount(0);
  await expect(page.locator('.summary-card-paid')).toHaveCount(0);
  await expect(page.locator('.mapbox-metric-control')).toHaveCount(0);
  await expect(page.locator('.mapbox-claims-drawer .ranking-note')).toContainText('仅展示地区汇总');
  await expect(page.getByRole('button', { name: '筛选与搜索' })).toHaveCount(0);
  await expect(page.locator('.mapbox-claims-drawer .ranking-item:not(:disabled)')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(forbiddenRequests).toEqual([]);
  expect(summaryRequests.length).toBeGreaterThan(0);
  expect(summaryRequests.every(url => !/[?&](province|city|district)=/.test(url))).toBe(true);
  expect(summaryRequests.every(url => /[?&]type=all(?:&|$)/.test(url))).toBe(true);
});

test('authorized public test snapshot exposes structured details and date/type/region filters', async ({ page }) => {
  const requests: string[] = [];
  await page.route('**/api/v1/meta**', async route => {
    const response = await route.fetch();
    const meta = await response.json();
    await route.fulfill({ response, json: {
      ...meta,
      mode: 'commercial', publicTestData: true,
      features: { claimsDetails: true, weather: true, amountMetric: true },
      dataInfo: { version: 'batch', importedAt: '2026-11-25T00:00:00.000Z', earliestDate: '2020-01-01', dateBasis: 'closed', amountBasis: 'claim-money', amountCurrency: 'CNY', amountUnit: '元' },
      latestDate: '2025-12-31',
    } });
  });
  await page.route('**/api/v1/risk/summary?**', route => {
    const url = new URL(route.request().url());
    const province = url.searchParams.get('province');
    const regions = province
      ? [{ adcode: '330100', name: '杭州市', provinceCode: '330000', parentCode: '330000', level: 'city', center: [120.15, 30.28], count: 1, paidFen: 12500 }]
      : [{ adcode: '330000', name: '浙江省', provinceCode: '330000', parentCode: '100000', level: 'province', center: [120.15, 30.28], direct: false, count: 60, paidFen: 164036245 }];
    return route.fulfill({ json: { regions, totalCount: 60, totalPaidFen: 164036245, unallocatedCount: 0, unallocatedPaidFen: 0,
      updatedAt: '2026-11-25T00:00:00.000Z', source: 'test', start: url.searchParams.get('start'), end: url.searchParams.get('end'), type: url.searchParams.get('type') } });
  });
  await page.route('**/api/v1/risk/claims?**', async route => {
    requests.push(route.request().url());
    const url = new URL(route.request().url());
    const pageNumber = Number(url.searchParams.get('page') || 1);
    await route.fulfill({ json: {
      items: [{ id: 'PUBLIC-0001', regionName: '杭州市', type: '意外医疗', activityType: '徒步', occurredOn: '2025-05-10', paidFen: 12500 }],
      total: 1, page: pageNumber, pageSize: 8, totalPaidFen: 12500, updatedAt: '2026-11-25T00:00:00.000Z',
    } });
  });

  await page.goto('/');
  await page.getByRole('button', { name: '理赔数据' }).click();
  await expect(page.getByRole('button', { name: '查看全国案件明细' })).toHaveCount(0);
  await expect(page.getByLabel('统计周期')).toHaveValue('all');
  await expect(page.getByText('2020.01.01 — 2025.12.31')).toBeVisible();
  const firstProvince = page.getByRole('button', { name: '查看浙江省', exact: true });
  await expect(firstProvince).toBeEnabled();
  await firstProvince.click();
  await expect(page.locator('[data-testid="mapbox-map"]')).toHaveAttribute('data-region-code', '330000');
  await expect(page.getByRole('navigation', { name: '地图层级' })).toContainText('浙江省');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const firstCity = page.getByRole('button', { name: '查看杭州市', exact: true });
  await expect(firstCity).toBeEnabled();
  await firstCity.click();
  await expect(page.locator('[data-testid="mapbox-map"]')).toHaveAttribute('data-region-code', '330000');
  const cityDialog = page.getByRole('dialog', { name: '杭州市报案明细' });
  await expect(cityDialog).toContainText('2025/05/10');
  await expect(cityDialog.locator('thead')).toContainText('出险日期');
  await expect(cityDialog.locator('thead')).toContainText('案件类型');
  await expect(cityDialog.locator('thead')).toContainText('活动类型');
  await expect(cityDialog.locator('thead')).toContainText('理赔金额');
  await expect(cityDialog.locator('.table-description')).toContainText('理赔金额合计降序');
  await expect(cityDialog).not.toContainText('PUBLIC-0001');
  expect(requests.some(raw => {
    const url = new URL(raw);
    return url.searchParams.get('city') === '330100' && url.searchParams.has('page');
  })).toBe(true);
});
