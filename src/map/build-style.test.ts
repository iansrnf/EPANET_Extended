import { afterEach, describe, it, expect, vi } from "vitest";
import type { Style } from "mapbox-gl";
import { validate } from "@mapbox/mapbox-gl-style-spec";
import { buildBaseStyle, makeLayers } from "./build-style";
import { SYMBOLIZATION_NONE, type ILayerConfig } from "src/types";
import { nullSymbologySpec } from "src/map/symbology";
import { basemaps } from "src/map/basemaps";
import { getGoogleMapsSession } from "src/lib/google-map-tiles";

vi.mock("src/lib/google-map-tiles", () => ({
  GOOGLE_MAPS_DISPLAY_OPTIONS: { language: "en-US", region: "US" },
  getGoogleMapsSession: vi.fn(),
  getGoogleMapsTileUrl: () => "https://example.com/{z}/{x}/{y}.png",
}));

describe("buildBaseStyle", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    { basemap: basemaps.satellite, projection: { name: "globe" as const } },
    { basemap: basemaps.black, projection: undefined },
  ])(
    "targets 90 percent $basemap.name imagery detail while preserving provider metadata",
    async ({ basemap, projection }) => {
      const providerStyle: Style = {
        version: 8,
        name: "Provider style",
        ...(projection ? { projection } : {}),
        sources: {
          imagery: {
            type: "raster",
            tiles: ["https://example.com/provider/{z}/{x}/{y}.jpg"],
            tileSize: 512,
            maxzoom: 22,
          },
        },
        layers: [
          {
            id: "imagery",
            type: "raster",
            source: "imagery",
            paint: { "raster-opacity": 0.65 },
          },
        ],
      };
      const originalStyle = structuredClone(providerStyle);
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          json: () => Promise.resolve(providerStyle),
        }),
      );
      const layer: ILayerConfig = {
        ...basemap,
        id: "basemap",
        at: "a0",
        visibility: true,
        labelVisibility: true,
        tms: false,
      };

      const style = await buildBaseStyle({
        layerConfigs: new Map([[layer.id, layer]]),
        translate: (key) => key,
      });

      expect(style.projection).toEqual({ name: "mercator" });
      expect(style.sources).toEqual({
        ...originalStyle.sources,
        imagery: { ...originalStyle.sources.imagery, tileSize: 512 / 0.9 },
      });
      expect(
        512 / (style.sources.imagery as { tileSize: number }).tileSize,
      ).toBeCloseTo(0.9);
      expect(style.layers).toEqual(originalStyle.layers);
      expect(providerStyle).toEqual(originalStyle);
      expect(validate(style as never)).toEqual([]);
    },
  );

  it.each([basemaps.googleBlack, basemaps.googleSatellite])(
    "targets 90 percent $name imagery detail while preserving tile URLs and opacity",
    async (basemap) => {
      vi.mocked(getGoogleMapsSession).mockResolvedValue({
        session: "session",
        expiry: 2000003600,
        tileWidth: 512,
        tileHeight: 512,
        imageFormat: "jpeg",
      });
      const layer: ILayerConfig = {
        ...basemap,
        id: "basemap",
        at: "a0",
        visibility: true,
        labelVisibility: true,
        opacity: 0.7,
        tms: false,
      };

      const style = await buildBaseStyle({
        layerConfigs: new Map([[layer.id, layer]]),
        translate: (key) => key,
      });

      expect(style.projection).toEqual({ name: "mercator" });
      expect(style.sources.googleMapsSource1).toMatchObject({
        tiles: ["https://example.com/{z}/{x}/{y}.png"],
        tileSize: 512 / 0.9,
        maxzoom: 22,
      });
      expect(
        512 /
          (style.sources.googleMapsSource1 as { tileSize: number }).tileSize,
      ).toBeCloseTo(0.9);
      expect(style.layers[1]).toMatchObject({
        type: "raster",
        paint: { "raster-opacity": 0.7 },
      });
    },
  );

  it("targets 90% default raster detail without changing vector or terrain sources", async () => {
    const providerStyle: Style = {
      version: 8,
      name: "Mixed provider style",
      metadata: { "provider:version": "original" },
      sources: {
        imagery: {
          type: "raster",
          tiles: ["https://example.com/imagery/{z}/{x}/{y}.jpg"],
          bounds: [-125, 25, -66, 50],
          attribution: "Provider imagery",
          minzoom: 0,
          maxzoom: 19,
          scheme: "tms",
        },
        streets: {
          type: "vector",
          url: "mapbox://mapbox.mapbox-streets-v8",
        },
        terrain: {
          type: "raster-dem",
          tiles: ["https://example.com/terrain/{z}/{x}/{y}.png"],
          tileSize: 512,
          maxzoom: 14,
          encoding: "mapbox",
        },
      },
      layers: [
        { id: "imagery", type: "raster", source: "imagery" },
        {
          id: "roads",
          type: "line",
          source: "streets",
          "source-layer": "road",
        },
      ],
    };
    const originalStyle = structuredClone(providerStyle);
    vi.stubGlobal("fetch", () =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(providerStyle) }),
    );
    const layer: ILayerConfig = {
      ...basemaps.satellite,
      id: "basemap",
      at: "a0",
      visibility: true,
      labelVisibility: true,
      tms: false,
    };

    const style = await buildBaseStyle({
      layerConfigs: new Map([[layer.id, layer]]),
      translate: (key) => key,
    });

    expect(style.sources.imagery).toEqual({
      ...originalStyle.sources.imagery,
      tileSize: 512 / 0.9,
    });
    expect(
      512 / (style.sources.imagery as { tileSize: number }).tileSize,
    ).toBeCloseTo(0.9);
    expect(style.sources.streets).toBe(providerStyle.sources.streets);
    expect(style.sources.terrain).toBe(providerStyle.sources.terrain);
    expect(style.metadata).toEqual(originalStyle.metadata);
    expect(style.layers).toEqual(originalStyle.layers);
    expect(providerStyle).toEqual(originalStyle);
    expect(validate(style as never)).toEqual([]);
  });
});

// Mapbox rejects an invalid paint/layout expression at setStyle time and drops the whole
// style — the map never renders. Nothing else in the suite catches that: the map is mocked
// everywhere, so a layer is only ever built, never validated. Run the real spec validator.
const validateLayers = (layers: unknown[]): { message: string }[] => {
  const sources = Object.fromEntries(
    [
      "main-features",
      "delta-features",
      "icons",
      "delta-icons",
      "ephemeral",
      "map-overlay",
      "highlights",
      "asset-hover",
      "grid",
      "zones",
    ].map((id) => [
      id,
      { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    ]),
  );

  // glyphs/sprite come from the real base style these layers are pushed onto; without
  // them the validator flags every text-field for a problem the app doesn't have.
  return validate({
    version: 8,
    glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    sprite: "mapbox://sprites/mapbox/streets-v12",
    sources,
    layers,
  } as never) as { message: string }[];
};

describe("makeLayers", () => {
  it("builds layers mapbox accepts", () => {
    const layers = makeLayers({
      symbology: SYMBOLIZATION_NONE,
      previewProperty: null,
      nodeDefaults: nullSymbologySpec.node.defaults,
      linkDefaults: nullSymbologySpec.link.defaults,
    });

    expect(validateLayers(layers)).toEqual([]);
  });

  it("keeps zoom as the direct input of the arrow opacity interpolate", () => {
    const layers = makeLayers({
      symbology: SYMBOLIZATION_NONE,
      previewProperty: null,
      nodeDefaults: nullSymbologySpec.node.defaults,
      linkDefaults: nullSymbologySpec.link.defaults,
    });
    const arrows = layers.find(
      (layer) => layer.id === "main-features-pipe-arrows",
    ) as unknown as { paint: Record<string, unknown> };

    // Reading feature state (`hidden`) has to happen in the interpolate's output branches;
    // wrapping the interpolate to do it is what mapbox rejects.
    const opacity = arrows.paint["icon-opacity"] as unknown[];
    expect(opacity[0]).toBe("interpolate");
    expect(opacity[2]).toEqual(["zoom"]);
  });
});
