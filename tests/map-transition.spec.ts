import { test, expect } from '@playwright/test';

test('province and city views settle at the same framing as reset', async ({ page }) => {
  await page.goto('/?map=svg');
  await expect(page.getByRole('heading', { name: '全国省份排行' })).toBeVisible();

  async function verifyResetFraming(name: string, heading: string) {
    await page.getByRole('button', { name: `查看${name}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await page.waitForTimeout(850);
    const readMapBounds = () => page.locator('.map-canvas svg path').evaluateAll(paths => {
      const boxes = paths.map(path => path.getBoundingClientRect()).filter(box => box.width > 1 && box.height > 1);
      return boxes.length ? {
        x: Math.min(...boxes.map(box => box.left)), y: Math.min(...boxes.map(box => box.top)),
        width: Math.max(...boxes.map(box => box.right)) - Math.min(...boxes.map(box => box.left)),
        height: Math.max(...boxes.map(box => box.bottom)) - Math.min(...boxes.map(box => box.top)),
      } : null;
    });
    const afterDrillDown = await readMapBounds();
    await page.getByRole('button', { name: '重置地图视角', exact: true }).click();
    await page.waitForTimeout(700);
    const afterReset = await readMapBounds();
    expect(afterReset).not.toBeNull();
    expect(afterDrillDown).not.toBeNull();
    expect(afterReset!.x).toBeCloseTo(afterDrillDown!.x, 0);
    expect(afterReset!.y).toBeCloseTo(afterDrillDown!.y, 0);
    expect(afterReset!.width).toBeCloseTo(afterDrillDown!.width, 0);
    expect(afterReset!.height).toBeCloseTo(afterDrillDown!.height, 0);
  }

  await verifyResetFraming('浙江省', '浙江省城市排行');
  await verifyResetFraming('杭州市', '杭州市区县排行');
});
