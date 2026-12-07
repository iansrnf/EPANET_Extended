import {
  browserCanvasSetup,
  buildTileDescriptor,
  fetchTileFromUrl,
  offscreenCanvasSetup,
  queryClient,
  readElevationFromPixels,
  releaseTileImage,
  type CanvasSetupFn,
  type LngLat,
  type TileServerElevationSource,
} from "@epanet-js/elevations";
import { Unit } from "@epanet-js/quantity";

export const mapboxElevationSource: TileServerElevationSource = {
  type: "tile-server",
  id: "mapbox-default",
  enabled: true,
  tileUrlTemplate: `https://api.mapbox.com/v4/mapbox.terrain-rgb/{z}/{x}/{y}@2x.pngraw?access_token=${process.env.NEXT_PUBLIC_MAPBOX_TOKEN}`,
  tileZoom: 14,
  tileSize: 512,
  encoding: "terrain-rgb",
  elevationOffsetM: 0,
};

type FetchMapboxElevationsOptions = {
  signal?: AbortSignal;
  offline?: boolean;
  setUpCanvas?: CanvasSetupFn;
};

type TileSamples = {
  url: string;
  samples: { index: number; point: LngLat }[];
};

const MAX_MERCATOR_LATITUDE = 85.0511287798066;
const MAX_CONCURRENT_TILES = 4;

export async function fetchMapboxElevations(
  points: LngLat[],
  unit: Unit,
  {
    signal,
    offline = false,
    setUpCanvas = defaultCanvasSetup(),
  }: FetchMapboxElevationsOptions = {},
): Promise<(number | null)[]> {
  const elevations: (number | null)[] = points.map(() => null);
  if (signal?.aborted) return elevations;

  const tiles = new Map<string, TileSamples>();
  points.forEach((point, index) => {
    if (
      !Number.isFinite(point.lng) ||
      !Number.isFinite(point.lat) ||
      Math.abs(point.lat) > MAX_MERCATOR_LATITUDE
    ) {
      return;
    }
    const lng =
      point.lng >= -180 && point.lng < 180
        ? point.lng
        : ((((point.lng + 180) % 360) + 360) % 360) - 180;
    const lat = Math.max(
      -MAX_MERCATOR_LATITUDE + 1e-10,
      Math.min(MAX_MERCATOR_LATITUDE - 1e-10, point.lat),
    );
    const normalizedPoint = { lng, lat };
    const { url } = buildTileDescriptor(lng, lat, mapboxElevationSource);
    let tile = tiles.get(url);
    if (!tile) {
      tile = { url, samples: [] };
      tiles.set(url, tile);
    }
    tile.samples.push({ index, point: normalizedPoint });
  });

  const pendingTiles = [...tiles.values()];
  let nextTile = 0;

  await Promise.all(
    Array.from(
      { length: Math.min(MAX_CONCURRENT_TILES, pendingTiles.length) },
      async () => {
        while (!signal?.aborted && nextTile < pendingTiles.length) {
          const tile = pendingTiles[nextTile++];
          const queryKey = ["mapbox-elevation-tile", tile.url];
          try {
            const blob = offline
              ? queryClient.getQueryData<Blob>(queryKey)
              : await queryClient.fetchQuery({
                  queryKey,
                  queryFn: () => fetchTileFromUrl(tile.url, { attempts: 2 }),
                });
            if (!blob || signal?.aborted) continue;

            const { ctx, img } = await setUpCanvas(
              blob,
              mapboxElevationSource.tileSize,
            );
            try {
              if (signal?.aborted) continue;
              const size = mapboxElevationSource.tileSize;
              ctx.drawImage(img, 0, 0, size, size);
              const pixels = ctx.getImageData(0, 0, size, size).data;
              for (const { index, point } of tile.samples) {
                if (signal?.aborted) break;
                const elevation = readElevationFromPixels(
                  pixels,
                  point,
                  mapboxElevationSource,
                  unit,
                );
                elevations[index] = Number.isFinite(elevation)
                  ? elevation
                  : null;
              }
            } finally {
              releaseTileImage(img);
            }
          } catch {
            continue;
          }
        }
      },
    ),
  );

  return elevations;
}

function defaultCanvasSetup(): CanvasSetupFn {
  return typeof OffscreenCanvas !== "undefined" &&
    typeof createImageBitmap !== "undefined"
    ? offscreenCanvasSetup
    : browserCanvasSetup;
}
