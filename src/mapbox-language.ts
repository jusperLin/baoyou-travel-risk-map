export type MapboxLanguage = 'en' | 'zh-Hans';

type MapboxLanguageTarget = {
  setLanguage: (language: MapboxLanguage) => unknown;
};

export function applyMapboxLanguage(map: MapboxLanguageTarget, language: MapboxLanguage) {
  map.setLanguage(language);
}
