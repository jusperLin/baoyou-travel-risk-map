import assert from 'node:assert/strict';
import test from 'node:test';
import { projectConsularPublicSnapshot } from '../server/consular-public-snapshot.js';
import type { ConsularSafetyFeed } from '../shared/types.js';

test('public snapshot keeps eligible notices and strips private synchronization fields', () => {
  const feed: ConsularSafetyFeed = {
    sourceUrl: 'https://cs.mfa.gov.cn/aqtx/',
    items: [{
      sourceId: 'notice-1', sourceKey: 'mfa-safety', country: '全球', consulateName: '中国领事服务网',
      listingUrl: 'https://cs.mfa.gov.cn/aqtx/', title: '提醒中国公民关注安全', publishedAt: '2026-12-03T00:00:00+08:00',
      content: '摘要'.repeat(100), sourceUrl: 'https://cs.mfa.gov.cn/aqtx/202612/t20261203_12345678.html',
      contentHash: 'a'.repeat(64), fetchedAt: '2026-12-03T00:00:00.000Z',
      displayDecision: 'active_source_confirmed', displayReason: 'private reason', reviewAt: '2026-12-04T00:00:00.000Z',
    }],
    publishedCount: 1, reviewCount: 4, sourceCount: 48, stale: false, syncing: false,
    lastAttemptAt: '2026-12-03T00:00:00.000Z', lastSuccessAt: '2026-12-03T00:00:00.000Z', lastError: null,
  };
  const snapshot = projectConsularPublicSnapshot(feed);
  const serialized = JSON.stringify(snapshot);
  assert.equal(snapshot.items.length, 1);
  assert.equal(Array.from(snapshot.items[0].content).length, 120);
  assert.equal(serialized.includes('contentHash'), false);
  assert.equal(serialized.includes('fetchedAt'), false);
  assert.equal(serialized.includes('displayReason'), false);
  assert.equal(serialized.includes('reviewAt'), false);
  assert.equal(serialized.includes('private reason'), false);
  assert.equal(snapshot.reviewCount, 4);
});
