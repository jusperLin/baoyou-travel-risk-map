import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyConsularSafetyTitle, classifyConsularTopic } from '../shared/consular-safety.js';
import { createApp } from '../server/app.js';
import {
  CONSULAR_SAFETY_LIST_URL,
  CONSULAR_SAFETY_SYNC_INTERVAL_MS,
  CONSULAR_SOURCE_CONFIGS,
  ConsularSafetyFeedService,
  parseConsularSafetyArticle,
  parseConsularSafetyList,
  parseConsularSourceList,
} from '../server/consular-safety.js';

test('consular safety display categories follow clear wording in official titles', () => {
  assert.equal(classifyConsularSafetyTitle('提醒中国公民暂勿前往塔吉克斯坦'), 'avoid');
  assert.equal(classifyConsularSafetyTitle('提醒中国公民近期避免前往日本'), 'avoid');
  assert.equal(classifyConsularSafetyTitle('提醒中国公民谨慎赴帕劳旅游'), 'caution');
  assert.equal(classifyConsularSafetyTitle('提醒在委内瑞拉中国公民加强安全防范'), 'reminder');
});

test('consular topic rules filter fraud, routine travel and generic consular notices', () => {
  assert.equal(classifyConsularTopic('再次提醒中国公民警惕电信网络诈骗'), 'filtered_fraud');
  assert.equal(classifyConsularTopic('驻悉尼总领馆提醒中国游客春节假期注意安全'), 'filtered_routine_travel');
  assert.equal(classifyConsularTopic('中国驻古晋总领馆春节安全提醒'), 'filtered_routine_travel');
  assert.equal(classifyConsularTopic('一周领事提醒'), 'filtered_event_or_general');
  assert.equal(classifyConsularTopic('提醒中国公民谨慎前往刚果（金）'), 'destination_risk');
  assert.equal(classifyConsularTopic('提醒中国公民注意防范强降雨'), 'weather');
  assert.equal(classifyConsularTopic('提醒在委内瑞拉中国公民加强安全防范'), 'personal_security');
});

function listHtml() {
  return `<ul class="news-list">
    <li><a href="./202611/t20261103_12345678.html">提醒中国公民关注当地安全形势</a><span>2026-11-03</span></li>
    <li><a href="./202610/t20261028_12345677.html">提醒近期谨慎前往相关地区</a><span>2026-10-28</span></li>
  </ul>`;
}

function articleHtml(title: string, body: string) {
  return `<h1 class="article-title">${title}</h1>
    <div class="article-meta"><span>发布时间：2026-11-03 09:30</span></div>
    <div class="article-content"><p>${body}</p><script>ignored()</script></div>`;
}

test('consular safety parser accepts only the source listing and extracts article text', () => {
  const rows = parseConsularSafetyList(listHtml());
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sourceUrl, 'https://cs.mfa.gov.cn/aqtx/202611/t20261103_12345678.html');
  assert.equal(rows[0].sourceId, 't20261103_12345678');
  assert.throws(() => parseConsularSafetyList('<ul class="news-list"><li><a href="https://example.com/x.html">外站</a><span>2026-11-03</span></li></ul>'), /不符合预期/);
  assert.throws(() => parseConsularSafetyList('<ul class="news-list"></ul>'), /列表为空/);

  const notice = parseConsularSafetyArticle(articleHtml('官方提醒标题', '第一段<br>紧急电话：12308'), rows[0]);
  assert.equal(notice.title, '官方提醒标题');
  assert.equal(notice.publishedAt, '2026-11-03T09:30:00+08:00');
  assert.match(notice.content, /第一段\n紧急电话：12308/);
  assert.doesNotMatch(notice.content, /ignored/);
  assert.match(notice.contentHash, /^[a-f0-9]{64}$/);
});

test('consulate list parser filters unrelated notices and scopes article URLs to the configured host', () => {
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'fukuoka')!;
  const rows = parseConsularSourceList(`<div class="list">
    <a href="./202611/t20261111_12050001.htm">提醒领区中国游客注意出行安全</a>
    <a href="./202611/t20261110_12050002.htm">领事证件办理通知</a>
    <a href="https://example.com/t20261109_12050003.htm">提醒中国公民注意安全</a>
  </div>`, source);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceId, 'fukuoka:t20261111_12050001');
  assert.equal(rows[0].country, '日本');
  assert.equal(rows[0].sourceUrl, 'https://fukuoka.china-consulate.gov.cn/lsfw/lqbh/202611/t20261111_12050001.htm');
  assert.deepEqual(parseConsularSourceList('<a href="./202611/t20261111_12050004.htm">总领事会见地方议员</a>', source), []);
  assert.throws(() => parseConsularSourceList('<html>页面结构异常</html>', source), /结构无法识别/);
});

test('source allowlist covers the verifiable Asian and European consular sites', () => {
  const ids = new Set(CONSULAR_SOURCE_CONFIGS.map(source => source.id));
  const required = [
    'osaka', 'sapporo', 'fukuoka', 'nagasaki', 'nagoya', 'niigata', 'busan', 'gwangju', 'jeju',
    'kolkata', 'mumbai', 'karachi', 'dubai', 'kuching', 'kotakinabalu', 'penang', 'denpasar',
    'surabaya', 'davao', 'cebu', 'hochiminhcity', 'jeddah', 'erbil', 'abbas', 'almaty',
    'edinburgh', 'belfast', 'manchester', 'dusseldorf', 'frankfurt', 'hamburg', 'munich',
    'vladivostok', 'khabarovsk', 'kazan', 'saintpetersburg', 'ekaterinburg', 'irkutsk', 'barcelona', 'firenze', 'milano',
    'gdansk', 'gothenburg', 'marseille', 'odessa',
  ];
  assert.equal(CONSULAR_SOURCE_CONFIGS.length, 48);
  assert.ok(required.every(id => ids.has(id)));
});

test('local consular API returns its snapshot without waiting for a long source sync', async t => {
  const original = { nodeEnv: process.env.NODE_ENV, vercel: process.env.VERCEL };
  process.env.NODE_ENV = 'test';
  delete process.env.VERCEL;
  let syncCalled = false;
  const server = createApp({ consularSafetyFeed: {
    getSnapshot: () => ({ sourceUrl: CONSULAR_SAFETY_LIST_URL, sourceUrls: [], items: [], lastAttemptAt: null, lastSuccessAt: null, lastError: null, syncing: syncCalled }),
    sync: () => { syncCalled = true; return new Promise<void>(() => {}); },
  } }).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original.nodeEnv;
    if (original.vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = original.vercel;
  });
  await new Promise<void>(resolve => server.on('listening', resolve));
  const port = (server.address() as { port: number }).port;
  const response = await Promise.race([
    fetch(`http://127.0.0.1:${port}/api/v1/notices/consular-safety`),
    new Promise<null>(resolve => setTimeout(() => resolve(null), 500)),
  ]);
  assert.ok(response);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).syncing, true);
});

test('filtered routine travel notices stay private while eligible undated notices are published', () => {
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'fukuoka')!;
  const safety = parseConsularSourceList('<a href="./202610/t20261001_12050011.htm">提醒中国公民注意户外活动安全</a>', source)[0];
  const avoid = parseConsularSourceList('<a href="./202611/t20261101_12050012.htm">提醒中国公民暂勿前往某地</a>', source)[0];
  const safetyNotice = parseConsularSafetyArticle(articleHtml('提醒中国公民注意户外活动安全', '请关注当地安全信息。'), safety, '2026-11-12T00:00:00.000Z');
  const avoidNotice = parseConsularSafetyArticle(articleHtml('提醒中国公民暂勿前往某地', '有关提醒请持续关注官方信息。'), avoid, '2026-11-12T00:00:00.000Z');
  assert.equal(safetyNotice.displayDecision, 'filtered');
  assert.equal(safetyNotice.validityBasis, 'unknown');
  assert.equal(avoidNotice.displayDecision, 'active_source_confirmed');
  assert.equal(avoidNotice.validityBasis, 'source_confirmed_no_end');

  const weather = parseConsularSourceList('<a href="./202611/t20261101_12050013.htm">提醒中国公民注意防范强降雨等自然灾害</a>', source)[0];
  const weatherNotice = parseConsularSafetyArticle(articleHtml('提醒中国公民注意防范强降雨等自然灾害', '未来一周有强降雨，请避免前往受灾地区。'), weather, '2026-11-12T00:00:00.000Z');
  assert.equal(weatherNotice.noticeType, 'safety_reminder');
  assert.equal(weatherNotice.displayDecision, 'active_source_confirmed');
});

test('source-confirmed destination warnings can publish without an official end date', () => {
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'odessa')!;
  const row = parseConsularSourceList('<a href="./202203/t20220329_10655531.htm">危险！切勿前往敖德萨海边!</a>', source)[0];
  const notice = parseConsularSafetyArticle(
    articleHtml('危险！切勿前往敖德萨海边!', '安全风险提醒。').replace('2026-11-03', '2022-03-29'),
    row,
    '2026-11-12T00:00:00.000Z',
  );
  assert.equal(notice.displayDecision, 'active_source_confirmed');
  assert.match(notice.displayReason || '', /来源当前核验成功/);
});

test('article parser reads consulate pages using the official view-content container', () => {
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'irkutsk')!;
  const row = {
    sourceId: 'irkutsk:fixture', sourceKey: source.id, country: source.country, consulateName: source.consulateName,
    listingUrl: source.listingUrl, title: '官方安全提醒', sourceUrl: 'https://irkutsk.china-consulate.gov.cn/zytz/202602/t20260223_11861906.htm', listDate: '2026-02-23',
  };
  const html = '<h1>驻伊尔库茨克总领馆提醒中国公民注意安全</h1><div class="source">发布时间：2026-02-23 10:00</div><div class="view-content"><p>请密切关注当地安全形势，遵守当地法律法规。遇到紧急情况及时联系当地警方和中国驻当地使领馆。出行前应留意官方公告，并做好必要的安全防范和应急准备。</p></div>';
  const notice = parseConsularSafetyArticle(html, row);
  assert.match(notice.content, /做好必要的安全防范/);
  assert.equal(notice.publishedAt, '2026-02-23T10:00:00+08:00');
});

test('filtered notices cannot be published by a file override', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'consular-overrides-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'fukuoka')!;
  const listUrl = source.listingUrl; const articleUrl = `${new URL(listUrl).origin}/lsfw/lqbh/202611/t20261111_12050021.htm`;
  const overridePath = path.join(directory, 'overrides.json');
  await writeFile(overridePath, JSON.stringify({ decisions: { 'fukuoka:t20261111_12050021': { decision: 'publish', reviewAt: '2026-11-20T00:00:00.000Z', reason: '已人工核对仍适用' } } }));
  const fetcher: typeof fetch = async input => String(input) === listUrl
    ? new Response('<a href="./202611/t20261111_12050021.htm">提醒中国公民注意户外活动安全</a>', { headers: { 'content-type': 'text/html' } })
    : new Response(articleHtml('提醒中国公民注意户外活动安全', '请关注当地安全信息。'), { headers: { 'content-type': 'text/html' } });
  const service = new ConsularSafetyFeedService({ filePath: path.join(directory, 'feed.json'), overridePath, fetcher, requestDelayMs: 0, sources: [source] });
  await service.sync();
  const feed = service.getSnapshot();
  assert.equal(feed.items.length, 0);
  const saved = JSON.parse(await readFile(path.join(directory, 'feed.json'), 'utf8'));
  assert.equal(saved.records[0].displayDecision, 'filtered');
  assert.equal(saved.records[0].displayReason, '按主题规则过滤：filtered_routine_travel');
  assert.equal(saved.records[0].sourceUrl, articleUrl);
});

test('snapshot applies new topic filters to previously published cache rows', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'consular-topic-cache-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const base = {
    sourceId: 'fukuoka:cached', sourceKey: 'fukuoka', country: '日本', consulateName: '驻福冈总领事馆', listingUrl: 'https://fukuoka.china-consulate.gov.cn/',
    publishedAt: '2026-11-12T00:00:00.000Z', content: '提醒内容', sourceUrl: 'https://fukuoka.china-consulate.gov.cn/t20261112_12345678.htm',
    contentHash: 'a'.repeat(64), fetchedAt: '2026-11-12T00:00:00.000Z', displayDecision: 'active_source_confirmed',
  };
  await writeFile(path.join(directory, 'feed.json'), JSON.stringify({
    records: [{ ...base, sourceId: 'fukuoka:fraud', title: '提醒中国公民谨防电信诈骗' }, { ...base, sourceId: 'fukuoka:risk', title: '提醒在当地加强安全防范' }],
    items: [{ ...base, sourceId: 'fukuoka:fraud', title: '提醒中国公民谨防电信诈骗' }, { ...base, sourceId: 'fukuoka:risk', title: '提醒在当地加强安全防范' }],
    lastAttemptAt: null, lastSuccessAt: null, lastError: null,
  }));
  const service = new ConsularSafetyFeedService({ filePath: path.join(directory, 'feed.json'), sources: [] });
  const feed = service.getSnapshot();
  assert.deepEqual(feed.items.map(item => item.sourceId), ['fukuoka:risk']);
  assert.equal(feed.items[0].topicCategory, 'personal_security');
});

test('manual suppression wins for do-not-travel notices and expired approvals return to review', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'consular-override-boundaries-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = CONSULAR_SOURCE_CONFIGS.find(item => item.id === 'fukuoka')!;
  const overridePath = path.join(directory, 'overrides.json');
  await writeFile(overridePath, JSON.stringify({ decisions: {
    'fukuoka:t20261111_12050031': { decision: 'suppress', reason: '复核发现该提醒已被撤回' },
    'fukuoka:t20261111_12050032': { decision: 'publish', reviewAt: '2000-01-01T00:00:00.000Z' },
  } }));
  const listing = `<a href="./202611/t20261111_12050031.htm">提醒中国公民暂勿前往某地</a>
    <a href="./202611/t20261111_12050032.htm">提醒中国公民注意户外活动安全</a>`;
  const fetcher: typeof fetch = async input => String(input) === source.listingUrl
    ? new Response(listing, { headers: { 'content-type': 'text/html' } })
    : new Response(articleHtml(String(input).includes('12050031') ? '提醒中国公民暂勿前往某地' : '提醒中国公民注意户外活动安全', '请关注当地安全信息。'), { headers: { 'content-type': 'text/html' } });
  const service = new ConsularSafetyFeedService({ filePath: path.join(directory, 'feed.json'), overridePath, fetcher, requestDelayMs: 0, sources: [source] });
  await service.sync();

  const saved = JSON.parse(await readFile(path.join(directory, 'feed.json'), 'utf8'));
  assert.equal(service.getSnapshot().items.length, 0);
  assert.equal(saved.records.find((item: { sourceId: string }) => item.sourceId.endsWith('12050031')).displayDecision, 'needs_review');
  assert.equal(saved.records.find((item: { sourceId: string }) => item.sourceId.endsWith('12050032')).displayDecision, 'filtered');
  assert.match(saved.records.find((item: { sourceId: string }) => item.sourceId.endsWith('12050032')).displayReason, /主题规则过滤/);
});

test('consular safety sync updates revisions, avoids duplicate rows, and preserves cache on failure', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'consular-safety-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'feed.json');
  const overridePath = path.join(directory, 'overrides.json');
  const reviewAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await writeFile(overridePath, JSON.stringify({ decisions: {
    t20261103_12345678: { decision: 'publish', reviewAt },
    t20261028_12345677: { decision: 'publish', reviewAt },
  } }));
  let revised = false;
  let unavailable = false;
  const fetcher: typeof fetch = async input => {
    const url = String(input);
    if (unavailable) return new Response('offline', { status: 503, headers: { 'content-type': 'text/html' } });
    if (url === CONSULAR_SAFETY_LIST_URL) return new Response(listHtml(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    const row = parseConsularSafetyList(listHtml()).find(item => item.sourceUrl === url);
    assert.ok(row);
    const body = revised && row.sourceId === 't20261103_12345678' ? '修订后的正文' : '原始提醒正文';
    return new Response(articleHtml(row.title, body), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  const service = new ConsularSafetyFeedService({ filePath, overridePath, fetcher, requestDelayMs: 0, sources: [CONSULAR_SOURCE_CONFIGS[0]] });

  await service.sync();
  const first = service.getSnapshot();
  assert.equal(first.items.length, 2);
  assert.equal(new Set(first.items.map(item => item.sourceId)).size, 2);
  assert.equal(first.items[0].content, '原始提醒正文');
  assert.ok(first.lastSuccessAt);

  revised = true;
  await service.sync();
  const updated = service.getSnapshot();
  assert.equal(updated.items.length, 2);
  assert.equal(updated.items[0].content, '修订后的正文');
  assert.notEqual(updated.items[0].contentHash, first.items[0].contentHash);

  unavailable = true;
  await service.sync();
  const failed = service.getSnapshot();
  assert.equal(failed.items.length, 2);
  assert.equal(failed.lastSuccessAt, updated.lastSuccessAt);
  assert.ok(failed.lastAttemptAt);
  assert.match(failed.lastError || '', /HTTP 503/);
  assert.equal(CONSULAR_SAFETY_SYNC_INTERVAL_MS, 2 * 60 * 60 * 1000);

  const restored = new ConsularSafetyFeedService({ filePath, overridePath, fetcher, requestDelayMs: 0, sources: [CONSULAR_SOURCE_CONFIGS[0]] }).getSnapshot();
  assert.deepEqual(restored, failed);
  const saved = JSON.parse(await readFile(filePath, 'utf8'));
  assert.equal(saved.records.length, 2);
  assert.equal(saved.records[0].content, '修订后的正文');
  assert.equal(saved.records.every((item: { displayDecision: string }) => item.displayDecision === 'active_source_confirmed'), true);
});
