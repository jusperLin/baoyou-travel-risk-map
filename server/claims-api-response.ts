import { z } from 'zod';
import type { ImportInput } from './claims-store.js';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recordSchema = z.object({
  ByReportNo: z.string().trim().min(1),
  CaseTime: z.string().optional().default(''),
  CaseType: z.string().optional().default(''),
  InsuredActivity: z.string().optional().default(''),
  ClaimMoney: z.number().finite(),
  InsuredCity: z.string().optional().default(''),
});
const responseSchema = z.object({
  IsSuccess: z.boolean(),
  MsgCode: z.number().optional(),
  OData: z.array(recordSchema).nullable(),
  TotalCount: z.number().int().nonnegative(),
});

function toMinorUnits(value: number): number {
  const text = String(value);
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('ClaimMoney 超出两位小数或格式无效。');
  if (value < 0) throw new Error('ClaimMoney 为负值；负值业务含义未确认，批次未生成。');
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [units, fraction = ''] = unsigned.split('.');
  const minor = BigInt(units) * 100n + BigInt(fraction.padEnd(2, '0'));
  const signed = negative ? -minor : minor;
  const result = Number(signed);
  if (!Number.isSafeInteger(result)) throw new Error('ClaimMoney 超出安全整数范围。');
  return result;
}

function toBeijingTimestamp(value: string): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error('CaseTime 格式无效，预期北京时间 yyyy-MM-dd HH:mm:ss。');
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)
    || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    throw new Error('CaseTime 日期时间无效。');
  }
  return `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`;
}

export function normalizeClaimsApiResponse(
  raw: unknown,
  queryRange: { start: string; end: string },
): Omit<ImportInput, 'fileSha256' | 'sourceSystem'> | null {
  const range = z.object({ start: dateSchema, end: dateSchema }).parse(queryRange);
  if (range.start >= range.end) throw new Error('上游结案时间查询范围无效。');
  const response = responseSchema.parse(raw);
  if (!response.IsSuccess) throw new Error(`理赔接口业务请求失败（MsgCode ${response.MsgCode ?? 'unknown'}）。`);
  if (!response.OData) throw new Error('理赔接口成功响应缺少 OData 数组。');
  if (response.TotalCount !== response.OData.length) throw new Error('理赔接口 TotalCount 与 OData 记录数不一致。');
  if (response.OData.length === 0) return null;

  const sourceIds = response.OData.map(record => record.ByReportNo);
  if (new Set(sourceIds).size !== sourceIds.length) throw new Error('理赔接口响应含重复 ByReportNo；批次未生成。');

  return {
    sourceName: 'company-claims-test-api',
    sheet: 'OData',
    hiddenCount: 0,
    summaryRowCount: 0,
    dateBasis: 'closed',
    dateRange: range,
    amountBasis: 'claim-money',
    amountDefinition: 'ClaimMoney',
    rows: response.OData.map((record, index) => ({
      sourceRow: index + 1,
      sourceId: record.ByReportNo,
      occurredAt: toBeijingTimestamp(record.CaseTime),
      closedWindowStart: range.start,
      closedWindowEndExclusive: range.end,
      typeRaw: record.CaseType,
      activityRaw: record.InsuredActivity,
      locationRaw: record.InsuredCity,
      amountMinor: toMinorUnits(record.ClaimMoney),
    })),
  };
}
