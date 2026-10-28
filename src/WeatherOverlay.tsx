import { useLayoutEffect, useRef } from 'react';
import { WeatherIcon } from './WeatherIcon';
import { riskNames } from '../shared/weather';
import type { WeatherMarker, WeatherSelection, Point } from './weather-layout';

export function WeatherOverlay({ markers, visible, onSelect, reducedMotion }: {
  markers: WeatherMarker[]; visible: boolean; reducedMotion: boolean;
  onSelect: (selection: WeatherSelection) => void;
}) {
  const previous = useRef<WeatherMarker[]>([]);
  const origins = new Map(markers.map(marker => {
    const eventIds = new Set(marker.warnings.map(w => w.id));
    const ancestor = previous.current.find(old => old.warnings.some(w => eventIds.has(w.id)));
    return [marker.id, ancestor?.point];
  }));
  useLayoutEffect(() => { previous.current = markers; }, [markers]);
  return <div className={`weather-overlay ${visible ? 'is-visible' : ''}`} aria-hidden={!visible} data-testid="weather-overlay">
    <svg className="weather-leaders" width="100%" height="100%" aria-hidden="true">
      {markers.filter(marker => Math.hypot(marker.point[0] - marker.anchor[0], marker.point[1] - marker.anchor[1]) > .5).map(marker => <g key={marker.id} data-leader-id={marker.id}>
        <line x1={marker.anchor[0]} y1={marker.anchor[1]} x2={marker.point[0]} y2={marker.point[1]} />
        <circle cx={marker.anchor[0]} cy={marker.anchor[1]} r={2.5} />
      </g>)}
    </svg>
    {markers.map(marker => <Marker key={marker.id} marker={marker} origin={origins.get(marker.id)} reducedMotion={reducedMotion} visible={visible} onSelect={onSelect} />)}
  </div>;
}
function Marker({ marker, origin, reducedMotion, visible, onSelect }: {
  marker: WeatherMarker; origin?: Point; reducedMotion: boolean; visible: boolean;
  onSelect: (selection: WeatherSelection) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!origin || reducedMotion) return;
    const animation = element.current?.animate([
      { transform: `translate(${origin[0]}px, ${origin[1]}px)`, opacity: 0 },
      { transform: `translate(${marker.point[0]}px, ${marker.point[1]}px)`, opacity: 1 },
    ], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' });
    return () => animation?.cancel();
    // Animate only a newly split node; subsequent movement tracks the map directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const label = `${marker.title}未来7天天气风险，${marker.highest.level}${riskNames[marker.highest.kind]}，${marker.count}个区县模拟点`;
  return <div ref={element} className={`weather-marker severity-${marker.highest.level}`} style={{ transform: `translate(${marker.point[0]}px, ${marker.point[1]}px)` }} data-marker-id={marker.id} data-clustered={marker.clustered}>
    <div className="weather-marker-pill"><button className="weather-marker-main" tabIndex={visible ? 0 : -1} disabled={!visible} aria-label={label} title={label} onClick={() => onSelect({ title: marker.title, region: marker.region, warnings: marker.warnings })}>
      <WeatherIcon kind={marker.highest.kind} size={34} />
    </button></div>
  </div>;
}
