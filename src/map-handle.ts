import type { MapDestination, Region } from '../shared/types';

export type MapHandle = {
  zoom: (delta: number) => void;
  reset: () => void;
  home?: () => void;
  highlight?: (adcode?: string) => void;
  focus: (region: Region) => void;
  focusDestination?: (destination: MapDestination) => void;
};
