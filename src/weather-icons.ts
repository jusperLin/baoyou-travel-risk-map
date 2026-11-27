export function qWeatherIconPath(conditionCode?: string | number) {
  const code = String(conditionCode ?? '').trim();
  return /^\d{3,4}$/.test(code) ? `/weather/qweather-icons/${code}.svg` : undefined;
}
