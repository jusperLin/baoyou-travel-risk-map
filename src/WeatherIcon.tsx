import { useEffect, useState } from 'react';
import { Cloud, CloudLightning, CloudRain, CloudSnow, CloudFog, Sun, Wind, Tornado } from 'lucide-react';
import { qWeatherIconPath } from './weather-icons';

export function WeatherIcon({ kind, size = 24, conditionCode }: { kind: string; size?: number; conditionCode?: string | number }) {
  const iconPath = qWeatherIconPath(conditionCode);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [iconPath]);
  if (iconPath && !imageFailed) {
    return <img src={iconPath} width={size} height={size} className={`weather-icon weather-${kind}`} alt="" aria-hidden="true" onError={() => setImageFailed(true)} />;
  }
  const Icon = kind === 'storm' ? CloudLightning : kind === 'rain' ? CloudRain : kind === 'wind' ? Wind : kind === 'snow' ? CloudSnow : kind === 'fog' ? CloudFog : kind === 'typhoon' ? Tornado : kind === 'sun' ? Sun : Cloud;
  return <Icon size={size} strokeWidth={1.7} className={`weather-icon weather-${kind}`} aria-hidden="true" />;
}
