import type { FogSpecification } from 'mapbox-gl';

export type MapboxColorScheme = 'light' | 'dark';
type MapboxThemeTarget = {
  setConfigProperty: (fragmentId: string, key: string, value: unknown) => void;
  setFog: (fog: FogSpecification) => void;
};

const fogByColorScheme: Record<MapboxColorScheme, FogSpecification> = {
  light: { color: '#dcecf8', 'high-color': '#a9cde7', 'space-color': '#c7dff0', 'horizon-blend': .12, 'star-intensity': 0 },
  dark: { color: '#101923', 'high-color': '#19334a', 'space-color': '#05070b', 'horizon-blend': .12, 'star-intensity': 0 },
};

export function applyMapboxColorScheme(map: MapboxThemeTarget, colorScheme: MapboxColorScheme) {
  map.setConfigProperty('basemap', 'lightPreset', colorScheme === 'dark' ? 'night' : 'day');
  map.setFog(fogByColorScheme[colorScheme]);
}
