import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.argv[2] || 'http://127.0.0.1:5173/';
const outputDirectory = path.resolve(process.argv[3] || 'artifacts/map-performance');
const slowProfile = process.argv.includes('--slow4g');

await mkdir(outputDirectory, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const cdp = await page.context().newCDPSession(page);
const traceEvents = [];
const consoleErrors = [];
const failedRequests = [];
cdp.on('Tracing.dataCollected', event => traceEvents.push(...event.value));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('requestfailed', request => failedRequests.push(new URL(request.url()).origin));

await page.addInitScript(() => {
  const probe = { fcp: null, lcp: null, events: [], longTasks: [], frames: 0, lastFrame: 0, scenarioStart: 0 };
  Object.defineProperty(window, '__mapPerfProbe', { value: probe });
  try {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (entry.name === 'first-contentful-paint') probe.fcp = entry.startTime;
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) probe.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) probe.events.push({ startTime: entry.startTime, duration: entry.duration });
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) probe.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  const sampleFrame = timestamp => {
    if (probe.lastFrame) probe.frames++;
    probe.lastFrame = timestamp;
    requestAnimationFrame(sampleFrame);
  };
  requestAnimationFrame(sampleFrame);
});

if (slowProfile) {
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8,
    connectionType: 'cellular4g',
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
}
await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.getByRole('button', { name: '理赔数据' }).waitFor({ state: 'visible', timeout: 60000 });
await page.waitForFunction(() => {
  const map = document.querySelector('[data-testid="mapbox-map"]');
  return map?.getAttribute('data-camera-phase') === 'settled' || !!map?.querySelector('.mapbox-error');
}, undefined, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);

async function measure(name, action, screenshotName) {
  traceEvents.length = 0;
  await page.evaluate(() => {
    window.__mapPerfProbe.frames = 0;
    window.__mapPerfProbe.lastFrame = 0;
    window.__mapPerfProbe.events = [];
    window.__mapPerfProbe.longTasks = [];
    window.__mapPerfProbe.scenarioStart = performance.now();
  });
  const traceComplete = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,blink.user_timing,v8.execute',
    transferMode: 'ReturnAsStream',
  });
  const startedAt = Date.now();
  await action();
  await page.waitForTimeout(850);
  const elapsedMs = Date.now() - startedAt;
  const probe = await page.evaluate(() => ({ ...window.__mapPerfProbe }));
  await cdp.send('Tracing.end');
  const { stream } = await traceComplete;
  let traceJson = '';
  while (true) {
    const part = await cdp.send('IO.read', { handle: stream, size: 1024 * 1024 });
    traceJson += part.data;
    if (part.eof) break;
  }
  await cdp.send('IO.close', { handle: stream });
  const tracePath = path.join(outputDirectory, `${name}.trace.json`);
  await writeFile(tracePath, traceJson);
  const events = JSON.parse(traceJson).traceEvents || traceEvents;
  const longTasks = probe.longTasks.filter(task => task.startTime >= probe.scenarioStart && task.duration > 50);
  const eventTimingMaxMs = Math.max(0, ...probe.events
    .filter(event => event.startTime >= probe.scenarioStart)
    .map(event => event.duration));
  const screenshotPath = path.join(outputDirectory, screenshotName);
  await page.screenshot({ path: screenshotPath, animations: 'disabled' });
  return {
    name,
    elapsedMs,
    longTaskCount: longTasks.length,
    longTaskTotalMs: Number(longTasks.reduce((sum, task) => sum + task.duration, 0).toFixed(2)),
    longestTaskMs: Number(Math.max(0, ...longTasks.map(task => task.duration)).toFixed(2)),
    fcpMs: probe.fcp == null ? null : Number(probe.fcp.toFixed(1)),
    lcpMs: probe.lcp == null ? null : Number(probe.lcp.toFixed(1)),
    eventTimingMaxMs: Number(eventTimingMaxMs.toFixed(1)),
    animationFrameCallbacksPerSecond: Number((probe.frames / (elapsedMs / 1000)).toFixed(1)),
    screenshot: screenshotPath,
    trace: tracePath,
  };
}

const results = [];
try {
  results.push(await measure('drawer-open',
    () => page.getByRole('button', { name: '理赔数据' }).click(), 'claims-drawer-open.png'));
  results.push(await measure('drawer-close',
    () => page.getByRole('button', { name: '关闭理赔面板' }).click(), 'claims-drawer-closed.png'));
  await page.getByRole('button', { name: '理赔数据' }).click();
  const firstRankingItem = page.locator('.ranking-item').first();
  await firstRankingItem.waitFor({ state: 'visible', timeout: 30000 });
  results.push(await measure('province-hover', () => firstRankingItem.hover(), 'province-hover.png'));
  await page.getByRole('button', { name: '地图控制' }).click();
  const countMetric = page.getByRole('button', { name: '案件数量', exact: true });
  await countMetric.waitFor({ state: 'visible', timeout: 10000 });
  results.push(await measure('metric-switch', () => countMetric.click(), 'metric-switch-count.png'));
  const summary = {
    baseUrl,
    viewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
    profile: slowProfile ? { network: '4G 1.6Mbps/750kbps RTT 150ms', cpuThrottle: '4x applied before navigation' } : 'default',
    mapCanvasPresent: await page.locator('.mapboxgl-canvas').count() > 0,
    mapState: await page.locator('.mapbox-error').count() ? 'error' : await page.locator('[data-testid="mapbox-map"]').getAttribute('data-camera-phase') === 'settled' ? 'loaded' : 'loading',
    mapStatus: await page.locator('.mapbox-status, .map-status').allTextContents(),
    consoleErrors,
    failedRequestOrigins: [...new Set(failedRequests)],
    results,
  };
  await writeFile(path.join(outputDirectory, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await cdp.detach().catch(() => {});
  await browser.close();
}
