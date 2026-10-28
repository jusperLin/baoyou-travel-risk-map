import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClaimsHeatPoints, heatAreaColor, heatAreaColors, heatBreaks } from '../src/claims-heat';
import type { RegionStat } from '../shared/types';

const regions: RegionStat[] = [
  { adcode: '1', name: '甲', provinceCode: '1', parentCode: '100000', level: 'province', center: [1, 1], count: 1, paidFen: 100 },
  { adcode: '2', name: '乙', provinceCode: '2', parentCode: '100000', level: 'province', center: [2, 2], count: 9, paidFen: 900 },
  { adcode: '3', name: '丙', provinceCode: '3', parentCode: '100000', level: 'province', center: [3, 3], count: 0, paidFen: 0 },
];

test('claim heat points use the selected metric and omit zero-value regions', () => {
  const amount = buildClaimsHeatPoints(regions, 'amount', point => point, 10, 10);
  const count = buildClaimsHeatPoints(regions, 'count', point => point, 10, 10);
  assert.deepEqual(amount.map(point => point.value), [100, 900]);
  assert.deepEqual(count.map(point => point.value), [1, 9]);
  assert(amount[1].weight > amount[0].weight);
  assert(count[1].weight > count[0].weight);
});

test('claim heat points do not fabricate heat when all values are zero', () => {
  const empty = regions.map(region => ({ ...region, count: 0, paidFen: 0 }));
  assert.deepEqual(buildClaimsHeatPoints(empty, 'amount', point => point, 10, 10), []);
});

test('district heat fills every region, including zero values with a neutral color', () => {
  const breaks = heatBreaks(regions, 'amount');
  assert.equal(heatAreaColor(0, breaks), '#171b22');
  assert.notEqual(heatAreaColor(100, breaks), '#171b22');
  assert.notEqual(heatAreaColor(900, breaks), heatAreaColor(100, breaks));
});

test('all six legend colors are reachable for amount and count, with inclusive upper bands', () => {
  const districts = Array.from({ length: heatAreaColors.length }, (_, index) => ({ ...regions[0], count: (index + 1) * 10, paidFen: (index + 1) * 100 }));
  for (const metric of ['amount', 'count'] as const) {
    const breaks = heatBreaks(districts, metric);
    assert.equal(breaks.length, heatAreaColors.length - 1);
    assert.deepEqual(districts.map(region => heatAreaColor(metric === 'amount' ? region.paidFen : region.count, breaks)), heatAreaColors);
    breaks.forEach((boundary, index) => {
      assert.equal(heatAreaColor(boundary - 1, breaks), heatAreaColors[index]);
      assert.equal(heatAreaColor(boundary, breaks), heatAreaColors[index + 1]);
      assert.equal(heatAreaColor(boundary + 1, breaks), heatAreaColors[index + 1]);
    });
  }
});

test('maximum remains red with ties or a single positive value; empty data stays neutral', () => {
  for (const counts of [[10], [10, 10, 10], [1, 1, 2, 2, 3, 3], [0, 0, 10]]) {
    const data = counts.map(count => ({ ...regions[0], count, paidFen: count * 100 }));
    for (const metric of ['amount', 'count'] as const) {
      const maximum = Math.max(...data.map(region => metric === 'amount' ? region.paidFen : region.count));
      assert.equal(heatAreaColor(maximum, heatBreaks(data, metric)), heatAreaColors.at(-1));
    }
  }
  assert.equal(heatAreaColor(0, heatBreaks([], 'amount')), '#171b22');
});
