import { Cloud, CloudLightning, CloudRain, CloudSnow, CloudFog, Sun, Wind, Tornado } from 'lucide-react';
export function WeatherIcon({ kind, size = 24 }: { kind: string; size?: number }) {
  const Icon = kind === 'storm' ? CloudLightning : kind === 'rain' ? CloudRain : kind === 'wind' ? Wind : kind === 'snow' ? CloudSnow : kind === 'fog' ? CloudFog : kind === 'typhoon' ? Tornado : kind === 'sun' ? Sun : Cloud;
  return <Icon size={size} strokeWidth={1.7} className={`weather-icon weather-${kind}`} aria-hidden="true" />;
}
