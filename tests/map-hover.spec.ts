import { test, expect, type Page } from '@playwright/test';

const surface = '.map-canvas svg path[stroke="#8eafc2"], .map-canvas svg path[stroke="#176fc1"]';
const highlight = '.map-canvas svg path[stroke="#176fc1"]';

async function expectRaisedOutline(page: Page) {
  await expect(page.locator(highlight)).toHaveCount(1);
  await expect.poll(() => page.locator(highlight).evaluate(element => {
    const path = element as SVGPathElement, matrix = path.getScreenCTM()!;
    return Number(path.getAttribute('stroke-width')) * Math.hypot(matrix.a, matrix.b);
  })).toBeCloseTo(2.5, 2);
  // SVG paints later siblings on top; an earlier stroke is covered on shared borders.
  await expect.poll(() => page.locator(surface).evaluateAll(paths => paths.at(-1)?.getAttribute('stroke'))).toBe('#176fc1');
}

for (const width of [1440, 390]) {
  test(`Guizhou shared borders stay highlighted at ${width}px through hover and camera changes`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?map=svg');
    await page.getByRole('button', { name: '查看贵州省', exact: true }).click();
    const label = (name: string) => page.locator('.map-canvas svg text').filter({ hasText: new RegExp(`^${name}$`) });
    await expect(label('遵义')).toBeVisible();
    await page.getByLabel('显示天气预警图层').uncheck();
    await page.getByLabel('显示理赔热力图层').uncheck();
    const paths = await page.locator(surface).evaluateAll(paths => paths.map(path => path.getAttribute('d')));
    expect(paths).toHaveLength(9);
    // Source order: Guiyang, Liupanshui, Zunyi, Anshun, Bijie, Tongren, then the prefectures.
    for (const [name, index] of [['遵义', 2], ['铜仁', 5], ['毕节', 4]] as const) {
      await label(name).hover();
      await expectRaisedOutline(page);
      await expect(page.locator(highlight)).toHaveAttribute('d', paths[index]!);
    }
    await label('遵义').hover();
    await expectRaisedOutline(page);
    await page.screenshot({ path: `artifacts/screenshots/guizhou-shared-border-${width}.png` });
    await page.getByRole('button', { name: '放大地图', exact: true }).click();
    await label('遵义').hover();
    await expectRaisedOutline(page);
    const point = (await label('遵义').boundingBox())!;
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(point.x + point.width / 2 + 20, point.y + point.height / 2 + 15, { steps: 5 });
    await page.mouse.up();
    await label('遵义').hover();
    await expectRaisedOutline(page);
    await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
    await page.setViewportSize({ width: width + 20, height: 1000 });
    await label('遵义').hover();
    await expectRaisedOutline(page);
    await page.mouse.move(5, 5);
    await expect(page.locator(highlight)).toHaveCount(0);
    await page.getByRole('button', { name: '查看遵义市', exact: true }).focus();
    await expectRaisedOutline(page);
    await page.getByRole('button', { name: '查看毕节市', exact: true }).focus();
    await expectRaisedOutline(page);
    await page.getByRole('button', { name: '查看毕节市', exact: true }).evaluate(element => (element as HTMLElement).blur());
    await expect(page.locator(highlight)).toHaveCount(0);
    await label('遵义').click();
    await expect(page.getByRole('heading', { name: '遵义市区县排行' })).toBeVisible();
    await expect(page.locator('.map-status')).toHaveCount(0);
  });
}
