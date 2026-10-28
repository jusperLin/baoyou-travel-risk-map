import type { Summary } from '../shared/types.js';

export const DEFAULT_MIN_CELL_COUNT = 10;

export function protectCommercialSummary(summary: Summary, options: { amountMetric: boolean; minCellCount?: number; metric?: 'count' | 'amount'; scopeSuppressed?: boolean }): Summary {
  const threshold = options.minCellCount ?? DEFAULT_MIN_CELL_COUNT;
  const regions = summary.regions.map(region => ({ ...region }));
  const hidden = new Set(regions.filter(region => region.suppressed).map(region => region.adcode));
  for (const region of regions) if ((region.count ?? 0) > 0 && (region.count ?? 0) < threshold) hidden.add(region.adcode);

  const hasUnallocated = summary.unallocatedCount !== undefined;
  let unallocatedSuppressed = hasUnallocated && (summary.unallocatedCount === null || ((summary.unallocatedCount ?? 0) > 0 && (summary.unallocatedCount ?? 0) < threshold) || !!options.scopeSuppressed);
  let suppressedRegionCount = hidden.size;
  let complementarySuppressed = false;
  if (options.scopeSuppressed) for (const region of regions) hidden.add(region.adcode);

  // Suppress a second cell whenever one small child could otherwise be
  // recovered by subtracting visible children from its parent total.
  const suppressedCells = hidden.size + (unallocatedSuppressed ? 1 : 0);
  if (suppressedCells === 1) {
    const complementary = regions.filter(region => !hidden.has(region.adcode) && (region.count ?? 0) >= threshold)
      .sort((a, b) => (a.count ?? 0) - (b.count ?? 0) || a.adcode.localeCompare(b.adcode))[0];
    if (complementary) {
      hidden.add(complementary.adcode);
      suppressedRegionCount++;
      complementarySuppressed = true;
    } else if (hasUnallocated && !unallocatedSuppressed && (summary.unallocatedCount ?? 0) >= threshold) {
      unallocatedSuppressed = true;
      complementarySuppressed = true;
    }
  }

  for (const region of regions) {
    if (hidden.has(region.adcode)) {
      region.count = null;
      delete region.paidFen;
      region.suppressed = true;
    } else if (!options.amountMetric) delete region.paidFen;
  }

  const totalCountSuppressed = !!options.scopeSuppressed || suppressedCells > 0 || (summary.totalCount ?? 0) < threshold;
  const suppressAmounts = !options.amountMetric || options.metric !== 'amount' || totalCountSuppressed || suppressedRegionCount > 0 || unallocatedSuppressed;
  const publishAmounts = options.amountMetric && options.metric === 'amount' && !suppressAmounts;
  regions.sort((a, b) => {
    const left = publishAmounts ? a.paidFen : a.count;
    const right = publishAmounts ? b.paidFen : b.count;
    return (right ?? -1) - (left ?? -1) || a.adcode.localeCompare(b.adcode);
  });
  const result: Summary = {
    ...summary,
    regions,
    totalCount: totalCountSuppressed ? null : summary.totalCount,
    disclosure: { minCellCount: threshold, totalCountSuppressed, suppressedRegionCount, unallocatedSuppressed, scopeSuppressed: options.scopeSuppressed, amounts: suppressAmounts ? 'withheld' : 'available' },
  };

  if (suppressAmounts) {
    delete result.totalPaidFen;
    for (const region of result.regions) delete region.paidFen;
    delete result.unallocatedPaidFen;
  }
  if (unallocatedSuppressed) {
    result.unallocatedCount = null;
    delete result.unallocatedPaidFen;
  } else if (!options.amountMetric) delete result.unallocatedPaidFen;
  return result;
}
