import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ConsularSafetyFeedService } from '../server/consular-safety.js';

const output = path.resolve('functions/data/consular-safety-snapshot.json');
const feed = new ConsularSafetyFeedService().getSnapshot();
const snapshot = {
  sourceUrl: feed.sourceUrl,
  sourceUrls: feed.sourceUrls,
  items: feed.items.map(({ sourceId, sourceKey, country, consulateName, listingUrl, title, publishedAt, content, sourceUrl,
    noticeType, officialEffectiveFrom, officialEffectiveTo, validityBasis, topicCategory, displayDecision, lastSeenInListingAt }) => ({
    sourceId, sourceKey, country, consulateName, listingUrl, title, publishedAt,
    content: Array.from(content).slice(0, 120).join(''), sourceUrl, noticeType,
    officialEffectiveFrom, officialEffectiveTo, validityBasis, topicCategory, displayDecision, lastSeenInListingAt,
  })),
  publishedCount: feed.publishedCount,
  reviewCount: feed.reviewCount,
  sourceCount: feed.sourceCount,
  stale: feed.stale,
  syncing: false,
  lastAttemptAt: feed.lastAttemptAt,
  lastSuccessAt: feed.lastSuccessAt,
  lastError: feed.lastError ? '部分来源同步失败' : null,
};
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ output, bytes: Buffer.byteLength(JSON.stringify(snapshot)), publishedCount: feed.publishedCount, sourceCount: feed.sourceCount, lastSuccessAt: feed.lastSuccessAt }));
