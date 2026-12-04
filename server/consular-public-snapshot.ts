import type { ConsularSafetyFeed } from '../shared/types.js';

export function projectConsularPublicSnapshot(feed: ConsularSafetyFeed): ConsularSafetyFeed {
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
  return snapshot as unknown as ConsularSafetyFeed;
}
