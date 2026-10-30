import type { FogSpecification } from 'mapbox-gl';

type MapboxThemeTarget = {
  setConfigProperty: (fragmentId: string, key: string, value: unknown) => void;
  setFog: (fog: FogSpecification) => void;
};

const lightFog: FogSpecification = { color: '#dcecf8', 'high-color': '#a9cde7', 'space-color': '#c7dff0', 'horizon-blend': .12, 'star-intensity': 0 };

export function applyMapboxLightTheme(map: MapboxThemeTarget) {
  map.setConfigProperty('basemap', 'lightPreset', 'day');
  map.setFog(lightFog);
}
