import type { ConsularTopicCategory } from './types.js';

export type ConsularSafetyCategory = 'avoid' | 'caution' | 'reminder';

export function classifyConsularTopic(title: string): ConsularTopicCategory {
  if (/(?:暂勿|请勿|切勿|避免|不得|不宜).{0,20}(?:前往|赴|返回)|(?:谨慎|审慎|慎重).{0,12}(?:前往|赴)|高风险地区|武装冲突|撤离/u.test(title)) return 'destination_risk';
  if (/(?:电信|网络)?诈骗|反诈|換汇诈骗|换汇诈骗|假冒.{0,12}(?:使领馆|热线)|虚假广告骗局/u.test(title)) return 'filtered_fraud';
  if (/(?:假期|春节|五一|中秋|国庆|端午|暑期|寒假|节日期间|节日|亚运|展会|活动期间|活动安全|出游安全|旅行安全|旅游安全|户外活动|涉水|溺水|行车|交通安全|道路安全)/u.test(title)) return 'filtered_routine_travel';
  if (/(?:一般)?领事(?:安全)?提醒$|领事提醒：?$|一周领事提醒|海外公民登记|出行提示$/u.test(title)) return 'filtered_event_or_general';
  if (/(?:台风|暴雨|强降雨|强风|狂风|降雨|雨季|极端天气|恶劣天气|洪涝|风灾)/u.test(title)) return 'weather';
  if (/(?:地震|海啸|火山|山火|自然灾害|泥石流|山体滑坡)/u.test(title)) return 'natural_disaster';
  if (/(?:疫情|防疫|猴痘|感染|病毒|传染病)/u.test(title)) return 'health';
  if (/(?:签证|入境|出入境|护照|旅行证|身份证|非法务工|非法就劳|采金|申报义务|当地法规|当地法律|规定|新规|处罚)/u.test(title)) return 'local_rules';
  if (/(?:袭击|撤离|高风险|人身安全|安全防范|安全形势|安全风险|可疑物品|无人机|敏感设施|绑架|治安|安全意识)/u.test(title)) return 'personal_security';
  return 'other_risk';
}

export function classifyConsularSafetyTitle(title: string): ConsularSafetyCategory {
  if (/(?:暂勿|请勿|切勿|禁止|避免|不得|不宜|勿)(?:前往|赴)/u.test(title)) return 'avoid';
  if (/(?:谨慎|审慎|慎重)(?:前往|赴)/u.test(title)) return 'caution';
  return 'reminder';
}
