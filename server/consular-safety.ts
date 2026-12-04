import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { load } from 'cheerio';
import { z } from 'zod';
import { classifyConsularTopic } from '../shared/consular-safety.js';
import type {
  ConsularDisplayDecision,
  ConsularSafetyFeed,
  ConsularSafetyNotice,
  ConsularSourceConfig,
  ConsularValidityBasis,
} from '../shared/types.js';

export const CONSULAR_SAFETY_LIST_URL = 'https://cs.mfa.gov.cn/aqtx/';
export const CONSULAR_SAFETY_SYNC_INTERVAL_MS = 2 * 60 * 60 * 1000;
export const CONSULAR_SOURCE_ARTICLE_SCAN_LIMIT = 8;
export const CONSULAR_SAFETY_STORE_PATH = path.resolve('data/private/consular-safety-notices.json');
export const CONSULAR_SAFETY_OVERRIDE_PATH = path.resolve('data/private/consular-display-overrides.json');
export const CONSULAR_SAFETY_STATE_SCHEMA_VERSION = 1;
const FILTERED_TOPIC_CATEGORIES = new Set(['filtered_fraud', 'filtered_routine_travel', 'filtered_event_or_general']);

export const CONSULAR_SOURCE_CONFIGS: readonly ConsularSourceConfig[] = [
  { id: 'mfa-safety', country: '全球', consulateName: '中国领事服务网', homepageUrl: 'https://cs.mfa.gov.cn/', listingUrl: CONSULAR_SAFETY_LIST_URL, parser: 'mfa' },
  { id: 'osaka', country: '日本', consulateName: '驻大阪总领事馆', homepageUrl: 'https://osaka.china-consulate.gov.cn/', listingUrl: 'https://osaka.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'sapporo', country: '日本', consulateName: '驻札幌总领事馆', homepageUrl: 'https://sapporo.china-consulate.gov.cn/', listingUrl: 'https://sapporo.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'fukuoka', country: '日本', consulateName: '驻福冈总领事馆', homepageUrl: 'https://fukuoka.china-consulate.gov.cn/', listingUrl: 'https://fukuoka.china-consulate.gov.cn/lsfw/lqbh/', parser: 'consulate' },
  { id: 'nagasaki', country: '日本', consulateName: '驻长崎总领事馆', homepageUrl: 'https://nagasaki.china-consulate.gov.cn/', listingUrl: 'https://nagasaki.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'nagoya', country: '日本', consulateName: '驻名古屋总领事馆', homepageUrl: 'https://nagoya.china-consulate.gov.cn/', listingUrl: 'https://nagoya.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'niigata', country: '日本', consulateName: '驻新潟总领事馆', homepageUrl: 'https://niigata.china-consulate.gov.cn/', listingUrl: 'https://niigata.china-consulate.gov.cn/wybs/lstx/', parser: 'consulate' },
  { id: 'busan', country: '韩国', consulateName: '驻釜山总领事馆', homepageUrl: 'https://busan.china-consulate.gov.cn/', listingUrl: 'https://busan.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'gwangju', country: '韩国', consulateName: '驻光州总领事馆', homepageUrl: 'https://gwangju.china-consulate.gov.cn/', listingUrl: 'https://gwangju.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'jeju', country: '韩国', consulateName: '驻济州总领事馆', homepageUrl: 'https://jeju.china-consulate.gov.cn/', listingUrl: 'https://jeju.china-consulate.gov.cn/ggl/', parser: 'consulate' },
  { id: 'kolkata', country: '印度', consulateName: '驻加尔各答总领事馆', homepageUrl: 'https://kolkata.china-consulate.gov.cn/', listingUrl: 'https://kolkata.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'mumbai', country: '印度', consulateName: '驻孟买总领事馆', homepageUrl: 'https://mumbai.china-consulate.gov.cn/', listingUrl: 'https://mumbai.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'karachi', country: '巴基斯坦', consulateName: '驻卡拉奇总领事馆', homepageUrl: 'https://karachi.china-consulate.gov.cn/', listingUrl: 'https://karachi.china-consulate.gov.cn/zytz/', parser: 'consulate' },
  { id: 'dubai', country: '阿联酋', consulateName: '驻迪拜总领事馆', homepageUrl: 'https://dubai.china-consulate.gov.cn/', listingUrl: 'https://dubai.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'kuching', country: '马来西亚', consulateName: '驻古晋总领事馆', homepageUrl: 'https://kuching.china-consulate.gov.cn/', listingUrl: 'https://kuching.china-consulate.gov.cn/lsfw/lszytz/', parser: 'consulate' },
  { id: 'kotakinabalu', country: '马来西亚', consulateName: '驻哥打基纳巴卢总领事馆', homepageUrl: 'https://kotakinabalu.china-consulate.gov.cn/', listingUrl: 'https://kotakinabalu.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'penang', country: '马来西亚', consulateName: '驻槟城总领事馆', homepageUrl: 'https://penang.china-consulate.gov.cn/', listingUrl: 'https://penang.china-consulate.gov.cn/lsfw/lstx/', parser: 'consulate' },
  { id: 'denpasar', country: '印度尼西亚', consulateName: '驻登巴萨总领事馆', homepageUrl: 'https://denpasar.china-consulate.gov.cn/', listingUrl: 'https://denpasar.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'surabaya', country: '印度尼西亚', consulateName: '驻泗水总领事馆', homepageUrl: 'https://surabaya.china-consulate.gov.cn/', listingUrl: 'https://surabaya.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'davao', country: '菲律宾', consulateName: '驻达沃总领事馆', homepageUrl: 'https://davao.china-consulate.gov.cn/', listingUrl: 'https://davao.china-consulate.gov.cn/lsfw/lstx/', parser: 'consulate' },
  { id: 'cebu', country: '菲律宾', consulateName: '驻宿务总领事馆', homepageUrl: 'https://cebu.china-consulate.gov.cn/', listingUrl: 'https://cebu.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'hochiminhcity', country: '越南', consulateName: '驻胡志明市总领事馆', homepageUrl: 'https://hochiminhcity.china-consulate.gov.cn/', listingUrl: 'https://hochiminhcity.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'jeddah', country: '沙特阿拉伯', consulateName: '驻吉达总领事馆', homepageUrl: 'https://jeddah.china-consulate.gov.cn/', listingUrl: 'https://jeddah.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'erbil', country: '伊拉克', consulateName: '驻埃尔比勒总领事馆', homepageUrl: 'https://erbil.china-consulate.gov.cn/', listingUrl: 'https://erbil.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'abbas', country: '伊朗', consulateName: '驻阿巴斯总领事馆', homepageUrl: 'https://abbas.china-consulate.gov.cn/', listingUrl: 'https://abbas.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'almaty', country: '哈萨克斯坦', consulateName: '驻阿拉木图总领事馆', homepageUrl: 'https://almaty.china-consulate.gov.cn/', listingUrl: 'https://almaty.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'sydney', country: '澳大利亚', consulateName: '驻悉尼总领事馆', homepageUrl: 'https://sydney.china-consulate.gov.cn/', listingUrl: 'https://sydney.china-consulate.gov.cn/lsbhyqw/lstx/', parser: 'consulate' },
  { id: 'brisbane', country: '澳大利亚', consulateName: '驻布里斯班总领事馆', homepageUrl: 'https://brisbane.china-consulate.gov.cn/', listingUrl: 'https://brisbane.china-consulate.gov.cn/lsfw11/lsfw3/lstx/', parser: 'consulate' },
  { id: 'edinburgh', country: '英国', consulateName: '驻爱丁堡总领事馆', homepageUrl: 'https://edinburgh.china-consulate.gov.cn/', listingUrl: 'https://edinburgh.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'belfast', country: '英国', consulateName: '驻贝尔法斯特总领事馆', homepageUrl: 'https://belfast.china-consulate.gov.cn/', listingUrl: 'https://belfast.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'manchester', country: '英国', consulateName: '驻曼彻斯特总领事馆', homepageUrl: 'https://manchester.china-consulate.gov.cn/', listingUrl: 'https://manchester.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'dusseldorf', country: '德国', consulateName: '驻杜塞尔多夫总领事馆', homepageUrl: 'https://dusseldorf.china-consulate.gov.cn/', listingUrl: 'https://dusseldorf.china-consulate.gov.cn/tztg/', parser: 'consulate' },
  { id: 'frankfurt', country: '德国', consulateName: '驻法兰克福总领事馆', homepageUrl: 'https://frankfurt.china-consulate.gov.cn/', listingUrl: 'https://frankfurt.china-consulate.gov.cn/lsyw/zytz1/', parser: 'consulate' },
  { id: 'hamburg', country: '德国', consulateName: '驻汉堡总领事馆', homepageUrl: 'https://hamburg.china-consulate.gov.cn/', listingUrl: 'https://hamburg.china-consulate.gov.cn/lsyws/lstx/', parser: 'consulate' },
  { id: 'munich', country: '德国', consulateName: '驻慕尼黑总领事馆', homepageUrl: 'https://munich.china-consulate.gov.cn/', listingUrl: 'https://munich.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'vladivostok', country: '俄罗斯', consulateName: '驻符拉迪沃斯托克总领事馆', homepageUrl: 'https://vladivostok.china-consulate.gov.cn/', listingUrl: 'https://vladivostok.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'khabarovsk', country: '俄罗斯', consulateName: '驻哈巴罗夫斯克总领事馆', homepageUrl: 'https://khabarovsk.china-consulate.gov.cn/', listingUrl: 'https://khabarovsk.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'kazan', country: '俄罗斯', consulateName: '驻喀山总领事馆', homepageUrl: 'https://kazan.china-consulate.gov.cn/', listingUrl: 'https://kazan.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'saintpetersburg', country: '俄罗斯', consulateName: '驻圣彼得堡总领事馆', homepageUrl: 'https://saintpetersburg.china-consulate.gov.cn/', listingUrl: 'https://saintpetersburg.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'ekaterinburg', country: '俄罗斯', consulateName: '驻叶卡捷琳堡总领事馆', homepageUrl: 'https://ekaterinburg.china-consulate.gov.cn/', listingUrl: 'https://ekaterinburg.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'irkutsk', country: '俄罗斯', consulateName: '驻伊尔库茨克总领事馆', homepageUrl: 'https://irkutsk.china-consulate.gov.cn/', listingUrl: 'https://irkutsk.china-consulate.gov.cn/zytz/', parser: 'consulate' },
  { id: 'barcelona', country: '西班牙', consulateName: '驻巴塞罗那总领事馆', homepageUrl: 'https://barcelona.china-consulate.gov.cn/', listingUrl: 'https://barcelona.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'firenze', country: '意大利', consulateName: '驻佛罗伦萨总领事馆', homepageUrl: 'https://firenze.china-consulate.gov.cn/', listingUrl: 'https://firenze.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'milano', country: '意大利', consulateName: '驻米兰总领事馆', homepageUrl: 'https://milano.china-consulate.gov.cn/', listingUrl: 'https://milano.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'gdansk', country: '波兰', consulateName: '驻波兰使馆（革但斯克领区）', homepageUrl: 'https://pl.china-embassy.gov.cn/', listingUrl: 'https://pl.china-embassy.gov.cn/lqfw/zytz/', parser: 'consulate' },
  { id: 'gothenburg', country: '瑞典', consulateName: '驻哥德堡总领事馆', homepageUrl: 'https://gothenburg.china-consulate.gov.cn/', listingUrl: 'https://gothenburg.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'marseille', country: '法国', consulateName: '驻马赛总领事馆', homepageUrl: 'https://marseille.china-consulate.gov.cn/', listingUrl: 'https://marseille.china-consulate.gov.cn/', parser: 'consulate' },
  { id: 'odessa', country: '乌克兰', consulateName: '驻敖德萨总领事馆', homepageUrl: 'https://odessa.china-consulate.gov.cn/', listingUrl: 'https://odessa.china-consulate.gov.cn/zlgxw/', parser: 'consulate' },
];

const sourceById = new Map(CONSULAR_SOURCE_CONFIGS.map(source => [source.id, source]));
const articlePath = /\/t\d{8}_\d+\.(?:html?|shtml)$/i;
const noticeSchema = z.object({
  sourceId: z.string().min(1), title: z.string().min(1), publishedAt: z.string().min(1), content: z.string().min(1),
  sourceUrl: z.string().url(), contentHash: z.string().regex(/^[a-f0-9]{64}$/), fetchedAt: z.string().datetime(),
  sourceKey: z.string().optional(), country: z.string().optional(), consulateName: z.string().optional(), listingUrl: z.string().url().optional(),
  noticeType: z.enum(['do_not_travel', 'safety_reminder', 'other']).optional(),
  officialEffectiveFrom: z.string().nullable().optional(), officialEffectiveTo: z.string().nullable().optional(),
  validityBasis: z.enum(['official_date', 'source_confirmed_no_end', 'recency_window', 'manual_override', 'unknown']).optional(),
  reviewAt: z.string().datetime().nullable().optional(),
  displayDecision: z.enum(['active', 'active_source_confirmed', 'needs_review', 'expired', 'superseded', 'invalid', 'filtered']).optional(),
  displayReason: z.string().optional(), lastSeenInListingAt: z.string().datetime().nullable().optional(),
  supersedesSourceId: z.string().nullable().optional(), supersededBySourceId: z.string().nullable().optional(), parserVersion: z.string().optional(),
});
const stateSchema = z.object({
  items: z.array(noticeSchema).default([]), records: z.array(noticeSchema).default([]),
  lastAttemptAt: z.string().datetime().nullable().default(null), lastSuccessAt: z.string().datetime().nullable().default(null),
  lastError: z.string().nullable().default(null),
});
const overrideSchema = z.object({ decisions: z.record(z.string(), z.object({
  decision: z.enum(['publish', 'suppress']), reviewAt: z.string().datetime().nullable().optional(), reason: z.string().optional(),
})).default({}) });
export type StoredState = z.infer<typeof stateSchema>;
export type ListingRow = {
  sourceId: string; sourceKey: string; country: string; consulateName: string; listingUrl: string;
  title: string; sourceUrl: string; listDate: string;
};

function normalizeText(value: string) {
  return value.replace(/\u00a0/g, ' ').replace(/\r/g, '').split('\n')
    .map(line => line.replace(/[\t ]+/g, ' ').trim()).filter(Boolean).join('\n');
}

function extractDate(value: string, fallbackYear?: number) {
  const match = value.match(/(20\d{2})\s*[年\/-]\s*(\d{1,2})\s*[月\/-]\s*(\d{1,2})\s*日?/u)
    || (fallbackYear ? value.match(/(\d{1,2})\s*[月\/-]\s*(\d{1,2})\s*日?/u) : null);
  if (!match) return undefined;
  const year = match.length === 4 ? Number(match[1]) : fallbackYear;
  const month = match.length === 4 ? Number(match[2]) : Number(match[1]);
  const day = match.length === 4 ? Number(match[3]) : Number(match[2]);
  if (!year || !month || !day) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function publishedAt(value: string, fallbackDate?: string) {
  const date = extractDate(value) || fallbackDate;
  if (!date) throw new Error('详情页发布时间格式无法识别');
  const time = value.match(/(?:\s|T)(\d{2}):(\d{2})/) || [];
  const timestamp = `${date}T${time[1] || '00'}:${time[2] || '00'}:00+08:00`;
  if (!Number.isFinite(Date.parse(timestamp))) throw new Error('详情页发布时间无效');
  return timestamp;
}

function sourceOrigin(source: ConsularSourceConfig) { return new URL(source.listingUrl).origin; }

function safeArticleUrl(href: string, source: ConsularSourceConfig, baseUrl = source.listingUrl) {
  const url = new URL(href, baseUrl);
  if (url.protocol !== 'https:' || url.origin !== sourceOrigin(source) || !articlePath.test(url.pathname)) {
    throw new Error('栏目包含不符合预期的详情链接');
  }
  return url.href;
}

function sourceIdFromUrl(url: string) {
  return /\/(t\d{8}_\d+)\.(?:html?|shtml)$/i.exec(new URL(url).pathname)?.[1];
}

function isRelevantTitle(title: string) {
  return title.length <= 160 && /(提醒|紧急提醒|安全提示|安全提醒|注意安全|暂勿|请勿|切勿|谨慎前往|避免前往|谨防|防范)/u.test(title);
}

function makeListingRow(source: ConsularSourceConfig, title: string, sourceUrl: string, rawDate: string): ListingRow | undefined {
  const articleId = sourceIdFromUrl(sourceUrl);
  const articleDate = /t(20\d{2})(\d{2})(\d{2})_/.exec(new URL(sourceUrl).pathname);
  const listDate = extractDate(rawDate) || (articleDate ? `${articleDate[1]}-${articleDate[2]}-${articleDate[3]}` : undefined);
  if (!articleId || !listDate || !title || !isRelevantTitle(title)) return undefined;
  return {
    sourceId: source.id === 'mfa-safety' ? articleId : `${source.id}:${articleId}`,
    sourceKey: source.id, country: source.country, consulateName: source.consulateName, listingUrl: source.listingUrl,
    title, sourceUrl, listDate,
  };
}

export function parseConsularSafetyList(html: string): ListingRow[] {
  const source = sourceById.get('mfa-safety')!;
  const $ = load(html);
  const rows = $('ul.news-list > li').toArray().map(node => {
    const row = $(node); const link = row.find('a[href]').first(); const title = normalizeText(link.text());
    const sourceUrl = safeArticleUrl(link.attr('href') || '', source); const listDate = row.find('span').last().text().trim();
    const result = makeListingRow(source, title, sourceUrl, listDate);
    if (!result || !/^\d{4}-\d{2}-\d{2}$/.test(listDate)) throw new Error('栏目条目字段不完整');
    return result;
  });
  if (!rows.length || new Set(rows.map(row => row.sourceId)).size !== rows.length) throw new Error('栏目列表为空或文章编号重复');
  return rows;
}

export function parseConsularSourceList(html: string, source: ConsularSourceConfig): ListingRow[] {
  if (source.parser === 'mfa') return parseConsularSafetyList(html);
  const $ = load(html); const rows: ListingRow[] = []; const seen = new Set<string>(); let articleLinkCount = 0;
  $('a[href]').each((_index, node) => {
    if (rows.length >= 24) return;
    const link = $(node); const title = normalizeText(link.text()); const href = link.attr('href') || '';
    let pathName = ''; try { pathName = new URL(href, source.listingUrl).pathname; } catch { return; }
    if (!title || !articlePath.test(pathName)) return;
    articleLinkCount += 1;
    try {
      const row = makeListingRow(source, title, safeArticleUrl(href, source), title);
      if (row && !seen.has(row.sourceId)) { seen.add(row.sourceId); rows.push(row); }
    } catch { /* Ignore navigation links outside the configured source. */ }
  });
  if (!articleLinkCount) throw new Error('来源页面列表为空或结构无法识别');
  return rows;
}

function firstText($: ReturnType<typeof load>, selectors: string[]) {
  for (const selector of selectors) { const text = normalizeText($(selector).first().text()); if (text) return text; }
  return '';
}

function firstBody($: ReturnType<typeof load>) {
  for (const selector of ['#News_Body_Txt_A', '.article-content', '.article_con', '.TRS_Editor', '#articleContent', '.view_default', '.view-content', '.content', '.news-content', '.detail-content']) {
    const body = $(selector).first(); if (body.length && normalizeText(body.text())) return body;
  }
  return undefined;
}

function classifyNoticeType(title: string, content: string): ConsularSafetyNotice['noticeType'] {
  if (/(暂勿|请勿|切勿|避免|不得|不宜).{0,12}(前往|赴)/u.test(title)) return 'do_not_travel';
  if (/(提醒|安全|风险|游客|中国公民|旅行|旅游|出行|台风|地震|海啸|涉水|灾害|防范|诈骗)/u.test(`${title}\n${content}`)) return 'safety_reminder';
  return 'other';
}

function extractOfficialEffectiveTo(value: string, published: string) {
  const match = value.match(/(?:有效期至|截至|截止(?:日期)?|持续至|适用至)\s*[:：]?\s*([^\s，。；;]{4,20})/u);
  const date = match ? extractDate(match[1], Number(published.slice(0, 4))) : undefined;
  return date ? `${date}T23:59:59+08:00` : null;
}

function decideNotice(notice: ConsularSafetyNotice, now = new Date(), override?: z.infer<typeof overrideSchema>['decisions'][string]): ConsularSafetyNotice {
  const noticeType = classifyNoticeType(notice.title, notice.content);
  const topicCategory = classifyConsularTopic(notice.title);
  const officialEffectiveTo = notice.officialEffectiveTo || extractOfficialEffectiveTo(`${notice.title}\n${notice.content}`, notice.publishedAt);
  const nowMs = now.getTime();
  let displayDecision: ConsularDisplayDecision = 'needs_review';
  let validityBasis: ConsularValidityBasis = 'unknown';
  let displayReason = '等待复核';
  const overrideExpired = override?.decision === 'publish' && !!override.reviewAt && nowMs >= Date.parse(override.reviewAt);
  if (FILTERED_TOPIC_CATEGORIES.has(topicCategory)) {
    displayDecision = 'filtered'; validityBasis = 'unknown'; displayReason = `按主题规则过滤：${topicCategory}`;
  } else if (officialEffectiveTo && nowMs > Date.parse(officialEffectiveTo)) {
    displayDecision = 'expired'; validityBasis = 'official_date'; displayReason = '已超过官方明确的适用日期';
  } else if (override?.decision === 'suppress') {
    displayDecision = 'needs_review'; validityBasis = 'manual_override'; displayReason = override.reason || '人工设置为不展示';
  } else if (officialEffectiveTo) {
    displayDecision = 'active'; validityBasis = 'official_date'; displayReason = '处于官方明确的适用日期内';
  } else if (overrideExpired) {
    validityBasis = 'manual_override'; displayReason = '人工批准已到复核时间，等待重新确认';
  } else {
    displayDecision = 'active_source_confirmed'; validityBasis = 'source_confirmed_no_end'; displayReason = '主题符合官网展示规则，来源当前核验成功；官方未注明截止日期';
  }
  return {
    ...notice, noticeType, topicCategory, officialEffectiveTo, validityBasis, displayDecision, displayReason,
    reviewAt: override?.decision === 'publish' && !overrideExpired && override.reviewAt
      ? override.reviewAt
      : new Date(nowMs + 24 * 60 * 60 * 1000).toISOString(),
    lastSeenInListingAt: now.toISOString(),
  };
}

export function parseConsularSafetyArticle(html: string, row: ListingRow, fetchedAt = new Date().toISOString()): ConsularSafetyNotice {
  const $ = load(html); const title = firstText($, ['#News_Body_Title', '.article-title', '.Article_Title', '.bigtitle', '.view-title', 'h1', '.title']) || normalizeText($('title').text()) || row.title;
  const meta = firstText($, ['#News_Body_Time', '.article-meta', '.Article_Source', '.source', '.info', '.time', '.view-date', '.date']);
  const body = firstBody($); if (!title || !body) throw new Error('详情页标题或正文缺失');
  body.find('script, style, iframe, object, svg, noscript').remove(); body.find('br').replaceWith('\n'); body.find('p, li, tr').append('\n'); body.find('td, th').append(' ');
  const content = normalizeText(body.text()); if (!content) throw new Error('详情页正文为空');
  const published = publishedAt(meta, row.listDate); const contentHash = createHash('sha256').update(`${title}\0${published}\0${content}`).digest('hex');
  return decideNotice({
    sourceId: row.sourceId, sourceKey: row.sourceKey, country: row.country, consulateName: row.consulateName, listingUrl: row.listingUrl,
    title, publishedAt: published, content, sourceUrl: row.sourceUrl, contentHash, fetchedAt,
  });
}

export function emptyConsularSafetyState(): StoredState { return { items: [], records: [], lastAttemptAt: null, lastSuccessAt: null, lastError: null }; }
export function parseConsularSafetyState(value: unknown): StoredState {
  const parsed = stateSchema.parse(value);
  const records = parsed.records.length ? parsed.records : parsed.items;
  return { ...parsed, records, items: records.filter(isPublicNotice) };
}
function isPublicNotice(item: ConsularSafetyNotice) { return item.displayDecision === 'active' || item.displayDecision === 'active_source_confirmed'; }

export class ConsularSafetyFeedService {
  private state: StoredState; private timer?: ReturnType<typeof setInterval>; private pending?: Promise<void>;
  private readonly filePath: string; private readonly overridePath: string; private readonly fetcher: typeof fetch; private readonly requestDelayMs: number; private readonly sources: readonly ConsularSourceConfig[];
  private readonly persistStateOverride?: (state: StoredState) => Promise<void>;

  constructor(options: { filePath?: string; overridePath?: string; fetcher?: typeof fetch; requestDelayMs?: number; sources?: readonly ConsularSourceConfig[]; initialState?: StoredState; persistState?: (state: StoredState) => Promise<void> } = {}) {
    this.filePath = options.filePath || CONSULAR_SAFETY_STORE_PATH; this.fetcher = options.fetcher || fetch;
    this.overridePath = options.overridePath || CONSULAR_SAFETY_OVERRIDE_PATH;
    this.requestDelayMs = options.requestDelayMs ?? 1000; this.sources = options.sources || CONSULAR_SOURCE_CONFIGS;
    this.persistStateOverride = options.persistState; this.state = options.initialState || this.readState();
  }

  getSnapshot(): ConsularSafetyFeed {
    const records = this.state.records.map(item => {
      const topicCategory = classifyConsularTopic(item.title);
      return FILTERED_TOPIC_CATEGORIES.has(topicCategory)
        ? { ...item, topicCategory, displayDecision: 'filtered' as const, displayReason: `按主题规则过滤：${topicCategory}` }
        : { ...item, topicCategory };
    });
    const items = records.filter(isPublicNotice).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    return {
      sourceUrl: CONSULAR_SAFETY_LIST_URL, sourceUrls: this.sources.map(source => source.listingUrl), items,
      publishedCount: items.length, reviewCount: records.filter(item => item.displayDecision === 'needs_review').length,
      sourceCount: this.sources.length, stale: !!this.state.lastError, syncing: !!this.pending,
      lastAttemptAt: this.state.lastAttemptAt, lastSuccessAt: this.state.lastSuccessAt, lastError: this.state.lastError,
    };
  }

  start() { if (this.timer) return; void this.sync(); this.timer = setInterval(() => { void this.sync(); }, CONSULAR_SAFETY_SYNC_INTERVAL_MS); this.timer.unref?.(); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = undefined; }
  sync() { if (this.pending) return this.pending; this.pending = this.syncOnce().finally(() => { this.pending = undefined; }); return this.pending; }

  private readState(): StoredState {
    if (!existsSync(this.filePath)) return emptyConsularSafetyState();
    try { return parseConsularSafetyState(JSON.parse(readFileSync(this.filePath, 'utf8'))); }
    catch { return { ...emptyConsularSafetyState(), lastError: '本地资讯缓存无法读取' }; }
  }

  private readOverrides() {
    if (!existsSync(this.overridePath)) return {} as z.infer<typeof overrideSchema>['decisions'];
    try { return overrideSchema.parse(JSON.parse(readFileSync(this.overridePath, 'utf8'))).decisions; }
    catch { return {} as z.infer<typeof overrideSchema>['decisions']; }
  }

  private async fetchHtml(value: string, source: ConsularSourceConfig) {
    const url = new URL(value); const listing = new URL(source.listingUrl);
    if (url.origin !== listing.origin || (url.href !== source.listingUrl && !articlePath.test(url.pathname))) throw new Error('请求地址超出来源白名单');
    const response = await this.fetcher(url, { headers: { 'User-Agent': 'TravelRiskMap consular notice sync', Accept: 'text/html' }, signal: AbortSignal.timeout(20000), redirect: 'error', cache: 'no-store' });
    if (!response.ok) throw new Error(`源站请求失败（HTTP ${response.status}）`);
    if (!response.headers.get('content-type')?.toLowerCase().includes('text/html')) throw new Error('源站响应不是 HTML 页面');
    const html = await response.text(); if (html.length > 2_000_000) throw new Error('源站页面超过允许大小'); return html;
  }

  private async saveState(state: StoredState) {
    if (this.persistStateOverride) { await this.persistStateOverride(state); return; }
    await mkdir(path.dirname(this.filePath), { recursive: true }); const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(state), 'utf8'); await rename(temporaryPath, this.filePath);
  }

  private async syncOnce() {
    const attemptedAt = new Date().toISOString(); const nextRecords: ConsularSafetyNotice[] = []; const errors: string[] = []; let successCount = 0;
    const overrides = this.readOverrides();
    for (const [sourceIndex, source] of this.sources.entries()) {
      if (sourceIndex > 0 && this.requestDelayMs > 0) await new Promise(resolve => setTimeout(resolve, this.requestDelayMs));
      try {
        const listingHtml = await this.fetchHtml(source.listingUrl, source); const rows = source.parser === 'mfa' ? parseConsularSafetyList(listingHtml) : parseConsularSourceList(listingHtml, source);
        const currentIds = new Set(rows.map(row => row.sourceId));
        const scanRows = rows.slice(0, CONSULAR_SOURCE_ARTICLE_SCAN_LIMIT);
        const scannedIds = new Set(scanRows.map(row => row.sourceId));
        for (const [index, row] of scanRows.entries()) {
          if (index > 0 && this.requestDelayMs > 0) await new Promise(resolve => setTimeout(resolve, this.requestDelayMs));
          try {
            const notice = parseConsularSafetyArticle(await this.fetchHtml(row.sourceUrl, source), row);
            nextRecords.push(decideNotice(notice, new Date(), overrides[notice.sourceId]));
          }
          catch (error) {
            errors.push(`${source.consulateName}/${row.sourceId}: ${error instanceof Error ? error.message : '详情解析失败'}`);
            const previous = this.state.records.find(item => item.sourceId === row.sourceId);
            if (previous) nextRecords.push(previous);
          }
        }
        const previous = this.state.records.filter(item => item.sourceKey === source.id && !currentIds.has(item.sourceId));
        for (const item of previous) nextRecords.push({ ...item, displayDecision: 'needs_review', displayReason: '文章已不在来源当前列表，等待复核' });
        for (const item of this.state.records.filter(record => record.sourceKey === source.id && currentIds.has(record.sourceId) && !scannedIds.has(record.sourceId))) {
          nextRecords.push(decideNotice(item, new Date(), overrides[item.sourceId]));
        }
        successCount += 1;
      } catch (error) {
        errors.push(`${source.consulateName}: ${error instanceof Error ? error.message : '来源同步失败'}`);
        for (const item of this.state.records.filter(record => record.sourceKey === source.id)) nextRecords.push(item);
      }
    }
    const byId = new Map<string, ConsularSafetyNotice>();
    for (const item of nextRecords) byId.set(item.sourceId, item);
    const records: ConsularSafetyNotice[] = byId.size ? [...byId.values()] : this.state.records.map(item => ({ ...item, displayDecision: 'needs_review', displayReason: '本次同步未生成可核验内容' as const }));
    const nextState: StoredState = { records, items: records.filter(isPublicNotice), lastAttemptAt: attemptedAt, lastSuccessAt: successCount ? new Date().toISOString() : this.state.lastSuccessAt, lastError: errors.length ? errors.slice(0, 8).join('；') : null };
    this.state = nextState;
    if (this.persistStateOverride) await this.saveState(nextState);
    else await this.saveState(nextState).catch(() => {});
    if (errors.length && process.env.NODE_ENV !== 'test') console.error(`[consular-safety] ${errors.join('；')}`);
  }
}
