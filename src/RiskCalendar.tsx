import type { Warning } from '../shared/types';
import { riskCalendar, riskNames } from '../shared/weather';
import { WeatherIcon } from './WeatherIcon';

export function RiskCalendar({ warnings, dates, compact = false }: { warnings: Warning[]; dates: string[]; compact?: boolean }) {
  return <div className={`risk-calendar ${compact ? 'compact-calendar' : ''}`}>
    {riskCalendar(warnings, dates).map(day => <div key={day.date} className={`risk-calendar-day ${day.highest ? `severity-${day.highest.level}` : ''}`} title={day.kinds.length ? day.kinds.map(k => riskNames[k]).join('、') : '暂无演示风险'}>
      <time dateTime={day.date}>{day.date.slice(5).replace('-', '/')}</time>
      {day.highest ? <><WeatherIcon kind={day.highest.kind} size={compact ? 18 : 24} /><strong>{riskNames[day.highest.kind]}</strong>{!compact && <small>{day.highest.level}{day.kinds.length > 1 ? ` · +${day.kinds.length - 1}类` : ''}</small>}</> : <><span className="no-risk">—</span><small>暂无</small></>}
    </div>)}
  </div>;
}
