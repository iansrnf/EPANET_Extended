import type { Style, TransformRequestFunction } from "mapbox-gl";

const RASTER_RESOLUTION_SCALE = 0.9;

export const withLowerRasterTileDetail = (style: Style): Style => ({
  ...style,
  sources: Object.fromEntries(
    Object.entries(style.sources).map(([id, source]) => [
      id,
      source.type === "raster"
        ? {
            ...source,
            tileSize: (source.tileSize ?? 512) / RASTER_RESOLUTION_SCALE,
          }
        : source,
    ]),
  ),
});

export const createRasterTileRequestTransform = (
  style: Style,
): TransformRequestFunction => {
  const retinaTilesets = new Set(
    Object.values(style.sources).flatMap((source) =>
      source.type === "raster" &&
      source.tileSize === 512 / RASTER_RESOLUTION_SCALE
        ? [source.url ?? "", ...(source.tiles ?? [])].flatMap((url) => {
            const tileset = url.match(mapboxRasterSource)?.[1];
            return tileset ? [tileset] : [];
          })
        : [],
    ),
  );

  return (url, resourceType) => {
    const tile = resourceType === "Tile" ? url.match(mapboxRasterTile) : null;
    return {
      url:
        tile && retinaTilesets.has(tile[2]) ? `${tile[1]}@2x${tile[3]}` : url,
    };
  };
};

const mapboxRasterTile =
  /^(https:\/\/(?:api\.mapbox\.com|(?:[a-d]\.)?tiles\.mapbox\.com)\/v4\/([^/]+)\/\d+\/\d+\/\d+)(\.(?:webp|png\d*|jpg\d*)(?:\?.*)?)$/i;

const mapboxRasterSource = /^mapbox:\/\/(?:tiles\/)?([^/?]+)/i;
