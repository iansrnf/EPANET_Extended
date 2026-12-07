import { atom } from "jotai";
import type { ElevationSource } from "src/lib/elevations";
import { mapboxElevationSource } from "src/lib/elevations/mapbox-elevations";

export const elevationSourcesAtom = atom<ElevationSource[]>([
  mapboxElevationSource,
]);
