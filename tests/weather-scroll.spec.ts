import { test, expect } from '@playwright/test';

test('Mapbox opens its static map shell when the metadata API is unavailable without requesting business data', async ({ page }) => {
  let metadataRequests = 0;
  let metadataStatus = 503;
  const businessRequests: string[] = [];
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/meta') {
      metadataRequests++;
      await route.fulfill({ status: metadataStatus, contentType: 'application/json', body: JSON.stringify({ error: metadataStatus === 503 ? '暂时不可用' : '未授权' }) });
      return;
    }
    businessRequests.push(url.pathname);
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '暂时不可用' }) });
  });

  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: '基础地图已打开' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '地图导航' })).toBeVisible();
  await expect(page.getByRole('button', { name: '理赔数据' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '天气 API' })).toHaveCount(0);
  await expect.poll(() => businessRequests).toEqual([]);

  metadataStatus = 401;
  await page.getByRole('button', { name: '重新连接' }).click();
  await expect.poll(() => metadataRequests).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('alert').getByText('登录状态已失效，请重新登录保游网。')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '基础地图已打开' })).toHaveCount(0);
});

test('metadata authorization failures do not enter the static-service fallback', async ({ page }) => {
  await page.route(url => new URL(url).pathname === '/api/v1/meta', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: '未授权' }) }));
  await page.goto('/');

  await expect(page.getByRole('alert').getByText('登录状态已失效，请重新登录保游网。')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '基础地图已打开' })).toHaveCount(0);
});

test('national weather reports unknown coverage instead of saying no risks when every point fails', async ({ page }) => {
  const failedRegions = Array.from({ length: 31 }, (_, index) => `代表点${index + 1}`);
  await page.route(url => new URL(url).pathname === '/api/v1/weather/national/forecast', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ source: '天气服务', issuedAt: '2026-11-24T00:00:00Z', fetchedAt: '2026-11-24T00:00:00Z', days: [], risks: [], monitoredRegions: 0, failedRegions, stale: false }),
  }));
  await page.route(url => new URL(url).pathname === '/api/v1/weather/national/alerts', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ source: '天气服务', sourceUrl: 'https://www.qweather.com', attributions: [], issuedAt: '2026-11-24T00:00:00Z', fetchedAt: '2026-11-24T00:00:00Z', alerts: [], alertFailedRegions: failedRegions, stale: false }),
  }));

  await page.goto('/');
  await page.getByRole('button', { name: '天气 API' }).click();
  const panel = page.locator('.forecast-risk-panel');
  await expect(panel.getByText('预报数据暂不可用，当前无法判断未来 7 天重点天气。')).toBeVisible();
  await expect(panel.getByText('官方预警查询暂不可用，不能据此判断当前没有预警。')).toBeVisible();
  await expect(panel.getByText('未来 7 天暂无达到重点阈值的天气。')).toHaveCount(0);
});

test('national forecast and official alerts keep their own failure states', async ({ page }) => {
  await page.route(url => new URL(url).pathname === '/api/v1/weather/national/forecast', route => route.fulfill({
    status: 502, contentType: 'application/json', body: JSON.stringify({ error: '天气服务暂不可用，请稍后重试。' }),
  }));
  await page.route(url => new URL(url).pathname === '/api/v1/weather/national/alerts', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ source: '天气服务', sourceUrl: 'https://www.qweather.com', attributions: [], issuedAt: '2026-11-24T00:00:00Z', fetchedAt: '2026-11-24T00:00:00Z', alerts: [], alertFailedRegions: [], stale: false }),
  }));

  await page.goto('/');
  await page.getByRole('button', { name: '天气 API' }).click();
  const panel = page.locator('.forecast-risk-panel');
  await expect(panel.getByText('天气服务暂不可用，请稍后重试。')).toBeVisible();
  await expect(panel.getByRole('heading', { name: '当前官方预警' })).toBeVisible();
  await expect(panel.getByText('0 条有效预警')).toBeVisible();
  await expect(panel.getByText('代表点当前未查询到有效官方预警。')).toBeVisible();
});

test('Mapbox national weather panel scrolls through forecast and official alerts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '天气 API' }).click();

  const panel = page.locator('.forecast-risk-panel');
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate(element => element.scrollHeight > element.clientHeight)).toBeTruthy();

  await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(panel.getByRole('heading', { name: '当前官方预警' })).toBeVisible();
  const forecastRiskHeading = panel.getByRole('heading', { name: '保游提示未来 7 天重点天气' });
  await expect(forecastRiskHeading).toBeVisible();
  await expect(forecastRiskHeading).toHaveCSS('color', 'rgb(36, 85, 92)');
  await expect(panel.getByText(/还有\s+\d+\s*项重点天气/)).toHaveCount(0);
  await expect(forecastRiskHeading).toHaveCSS('font-size', '14px');
  await expect(panel.getByRole('heading', { name: '当前官方预警' })).toHaveCSS('font-size', '14px');
  await expect(panel.getByRole('heading', { name: '全国天气风险' })).toHaveCount(0);
  await expect(panel.getByText(/预报 \d+\/31 个代表点 · 官方预警 \d+\/31 个代表点已查询/)).toHaveCount(0);

  const alertCard = panel.locator('.official-alert-card').first();
  const forecastDays = page.locator('.mapbox-forecast-block .forecast-days');
  await expect(alertCard).toBeVisible();
  await expect(alertCard.locator('.official-alert-heading strong')).toHaveCSS('font-size', '12px');
  await expect(alertCard.locator('p').first()).toHaveCSS('font-size', '10px');
  const alertDescription = alertCard.locator('.official-alert-description');
  const expandAlert = alertCard.getByRole('button', { name: '展开完整预警内容' });
  if (await expandAlert.count()) {
    await expandAlert.click();
    await expect(alertCard.getByRole('button', { name: '收起预警内容' })).toHaveAttribute('aria-expanded', 'true');
    await expect(alertDescription).not.toContainText('…');
    await alertCard.getByRole('button', { name: '收起预警内容' }).click();
    await expect(alertCard.getByRole('button', { name: '展开完整预警内容' })).toHaveAttribute('aria-expanded', 'false');
  } else {
    await expect(alertDescription).toBeVisible();
  }
  await expect(alertCard.locator('small').first()).toHaveCSS('font-size', '9px');
  const alertIcon = alertCard.locator('.official-alert-icon .weather-icon');
  await expect(alertIcon).toBeVisible();
  await expect.poll(() => alertIcon.evaluate(element => getComputedStyle(element).fill !== 'none')).toBeTruthy();
  await expect(alertIcon).toHaveCSS('fill-opacity', '0.12');
  await expect(forecastDays).toBeVisible();
  const forecastSource = page.locator('.mapbox-forecast-block .forecast-source');
  await expect(forecastSource).toBeVisible();
  await expect(forecastSource).toHaveCSS('text-align', 'left');
  await expect(forecastSource).not.toContainText('代表坐标附近');
  await expect(forecastSource).not.toContainText('developer.qweather.com/attribution');
  const forecastRiskIcon = panel.locator('.forecast-risk-card .warning-icon').first();
  await expect(forecastRiskIcon).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(forecastRiskIcon).toHaveCSS('padding', '0px');
  const weatherImage = page.locator('.mapbox-forecast-block img.weather-icon').first();
  await expect(weatherImage).toBeVisible();
  await expect.poll(() => weatherImage.evaluate(element => getComputedStyle(element).filter !== 'none')).toBeTruthy();
  await expect.poll(async () => {
    const labels = await panel.locator('.official-alert-heading > span').allTextContents();
    return labels.every(label => !/^(Unknown|Minor|Moderate|Severe|Extreme|一般|较重|严重|极端)$/.test(label.trim()))
      && labels.every(label => /影响|色|未知等级/.test(label.trim()));
  }).toBeTruthy();
  await expect.poll(async () => {
    const [alertStyle, forecastCardStyle] = await Promise.all([
      alertCard.evaluate(element => {
        const style = getComputedStyle(element);
        return { backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage, boxShadow: style.boxShadow };
      }),
      panel.locator('.forecast-risk-card').first().evaluate(element => {
        const style = getComputedStyle(element);
        return { backgroundImage: style.backgroundImage, borderRadius: style.borderRadius, boxShadow: style.boxShadow };
      }),
    ]);
    return alertStyle.backgroundImage === forecastCardStyle.backgroundImage
      && alertStyle.boxShadow === forecastCardStyle.boxShadow
      && alertCard.evaluate(element => getComputedStyle(element).borderRadius).then(radius => radius === forecastCardStyle.borderRadius);
  }).toBeTruthy();
});

test('long official alert descriptions can be expanded and collapsed', async ({ page }) => {
  const description = '陕西省气象台发布霜冻黄色预警：'.repeat(12);
  await page.route('**/api/v1/weather/national**', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      source: '天气 API', issuedAt: '2026-11-09T17:00:00+08:00', fetchedAt: '2026-11-09T17:00:00+08:00',
      days: [], risks: [], monitoredRegions: 31, failedRegions: [], stale: false, alertFailedRegions: [],
      alerts: [{
        id: 'long-description', senderName: '陕西省气象台', issuedTime: '2026-11-09T17:00:00+08:00',
        messageType: 'alert', supersedes: [], eventName: '霜冻', eventCode: 'frost', severity: 'moderate',
        colorCode: 'yellow', color: { red: 255, green: 190, blue: 0, alpha: 1 },
        effectiveTime: '2026-11-09T17:00:00+08:00', expireTime: '2026-11-10T17:00:00+08:00',
        headline: '陕西省气象台发布霜冻黄色预警', description,
        points: [{ regionCode: '610000', regionName: '陕西', coordinates: [108.9, 34.3] }],
      }],
    }),
  }));
  await page.goto('/');
  await page.getByRole('button', { name: '天气 API' }).click();

  const alertDescription = page.locator('.official-alert-description');
  await expect(alertDescription).toHaveText(`${Array.from(description).slice(0, 120).join('')}…`);
  const expand = page.getByRole('button', { name: '展开完整预警内容' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(alertDescription).toHaveText(description);
  const collapse = page.getByRole('button', { name: '收起预警内容' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(alertDescription).toHaveText(`${Array.from(description).slice(0, 120).join('')}…`);
});
