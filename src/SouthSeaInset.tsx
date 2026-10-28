import { insetPath, type MapGeometry } from './map-geometry';

export function SouthSeaInset({ geometry, onSelect }: { geometry: MapGeometry; onSelect: () => void }) {
  return <button className="south-sea-inset" aria-label="查看海南省及南海诸岛" onClick={onSelect}>
    <svg viewBox="0 0 126 138" role="img" aria-label="南海诸岛，边界来自现有地图数据">
      {geometry.features.map((feature, index) => <path key={index} d={insetPath(feature)} />)}
    </svg>
    <span>南海诸岛</span>
  </button>;
}
