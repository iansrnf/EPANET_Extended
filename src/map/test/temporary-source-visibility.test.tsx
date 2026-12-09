import { act, cleanup, waitFor } from "@testing-library/react";
import type { AnyLayer, Style } from "mapbox-gl";
import type { MapEngine } from "@epanet-js/map";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setInitialState } from "src/__helpers__/state";
import type { Store } from "src/state";
import { hoveredAssetIdAtom } from "src/state/asset-hover";
import { ephemeralStateAtom } from "src/state/drawing";
import { highlightsAtom } from "src/state/highlights";
import { layerConfigAtom, mapLoadingAtom } from "src/state/map";
import {
  TemporarySourceVisibility,
  type TemporarySourceId,
} from "src/map/temporary-source-visibility";
import { renderMap } from "./__helpers__/map";
import {
  getSourceFeatures,
  type MapTestEngine,
} from "./__helpers__/map-engine-mock";

vi.mock("@deck.gl/mapbox", () => ({ MapboxOverlay: class {} }));

vi.mock("src/map/overlays/customer-points", () => ({
  buildCustomerPointsOverlay: () => [],
  buildCustomerPointHoverOverlay: () => [],
  buildCustomerPointsHighlightOverlay: () => [],
  buildConnectCustomerPointsPreviewOverlay: () => [],
  buildMovingCustomerPointOverlay: () => [],
  applyCustomerPointsStyles: () => [],
  updateCustomerPointsOverlayVisibility: () => [],
}));

const IDS = { J1: 1, J2: 2 } as const;
const FIRST: [number, number] = [1, 1];
const SECOND: [number, number] = [4, 1];
const SOURCES: TemporarySourceId[] = ["ephemeral", "asset-hover", "highlights"];
const STYLE: Style = { version: 8, sources: {}, layers: [] };

beforeEach(() => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(STYLE) }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("temporary source visibility", () => {
  it.each(SOURCES)(
    "shows %s only while populated without repeated visibility writes",
    async (source) => {
      const { map, store } = await mountMap();
      const ids = sourceLayerIds(map, source);
      expect(ids.length).toBeGreaterThan(0);
      expectVisibility(map, source, "none");
      expect(getSourceFeatures(map, source)).toHaveLength(0);

      act(() => setSourceContent(store, source, IDS.J1));
      await waitFor(() => {
        expect(getSourceFeatures(map, source)).toHaveLength(1);
        expectVisibility(map, source, "visible");
      });
      const populatedWrites = visibilityWrites(map, ids);
      expect(populatedWrites.show).toEqual([ids]);
      expect(populatedWrites.hide).toEqual([]);

      act(() => setSourceContent(store, source, IDS.J2));
      await waitFor(() =>
        expect(getSourceFeatures(map, source)[0].geometry).toEqual({
          type: "Point",
          coordinates: SECOND,
        }),
      );
      expect(visibilityWrites(map, ids)).toEqual(populatedWrites);

      act(() => setSourceContent(store, source, null));
      await waitFor(() => {
        expect(getSourceFeatures(map, source)).toHaveLength(0);
        expectVisibility(map, source, "none");
      });
      expect(visibilityWrites(map, ids)).toEqual({
        show: [ids],
        hide: [ids],
      });
    },
  );

  it("restores unchanged populated sources after replacing the style", async () => {
    const { map, store } = await mountMap();
    act(() => {
      for (const source of SOURCES) setSourceContent(store, source, IDS.J1);
    });
    await waitFor(() => {
      for (const source of SOURCES) {
        expect(getSourceFeatures(map, source)).toHaveLength(1);
        expectVisibility(map, source, "visible");
      }
    });
    const ephemeral = store.get(ephemeralStateAtom);
    const highlights = store.get(highlightsAtom);

    act(() => store.set(layerConfigAtom, new Map(store.get(layerConfigAtom))));

    await waitFor(() => {
      expect(map.setStyle).toHaveBeenCalledTimes(2);
      for (const source of SOURCES) {
        expect(getSourceFeatures(map, source)).toHaveLength(1);
        expectVisibility(map, source, "visible");
      }
    });
    expect(store.get(ephemeralStateAtom)).toBe(ephemeral);
    expect(store.get(highlightsAtom)).toBe(highlights);
    const style = map.setStyle.mock.calls[1][0];
    for (const layer of style.layers) {
      if (
        "source" in layer &&
        SOURCES.includes(layer.source as TemporarySourceId)
      )
        expect(layer.layout?.visibility).toBe("none");
    }
  });

  it("preserves intended hidden layers and other style constraints", () => {
    const layers: AnyLayer[] = [
      {
        id: "preview",
        type: "symbol",
        source: "ephemeral",
        minzoom: 10,
        maxzoom: 20,
        filter: ["has", "preview"],
        layout: { "icon-image": "preview-icon" },
      },
      {
        id: "hidden-preview",
        type: "circle",
        source: "ephemeral",
        layout: { visibility: "none" },
      },
      { id: "network", type: "line", source: "main-features" },
    ];
    const original = structuredClone(layers);
    const policy = new TemporarySourceVisibility(layers);
    const map = {
      showLayers: vi.fn(),
      hideLayers: vi.fn(),
    } as unknown as MapEngine;

    expect(layers).toEqual([
      {
        ...original[0],
        layout: { "icon-image": "preview-icon", visibility: "none" },
      },
      original[1],
      original[2],
    ]);
    policy.setPopulated(map, "ephemeral", true);
    policy.setPopulated(map, "ephemeral", true);
    policy.setPopulated(map, "ephemeral", false);
    expect(map.showLayers).toHaveBeenCalledTimes(1);
    expect(map.showLayers).toHaveBeenCalledWith(["preview"]);
    expect(map.hideLayers).toHaveBeenCalledTimes(1);
    expect(map.hideLayers).toHaveBeenCalledWith(["preview"]);
  });
});

const mountMap = async () => {
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(IDS.J1, { coordinates: FIRST })
    .aJunction(IDS.J2, { coordinates: SECOND })
    .build();
  const store = setInitialState({ hydraulicModel });
  const map = await renderMap(store);
  await waitFor(() => {
    expect(map.setStyle).toHaveBeenCalledTimes(1);
    expect(store.get(mapLoadingAtom)).toBe(false);
    expect(getSourceFeatures(map, "main-features")).toHaveLength(2);
  });
  return { map, store };
};

const sourceLayerIds = (map: MapTestEngine, source: TemporarySourceId) =>
  map.setStyle.mock.calls
    .at(-1)![0]
    .layers.filter((layer) => "source" in layer && layer.source === source)
    .map((layer) => layer.id);

const expectVisibility = (
  map: MapTestEngine,
  source: TemporarySourceId,
  visibility: "visible" | "none",
) => {
  for (const id of sourceLayerIds(map, source))
    expect(map.map.getLayoutProperty(id, "visibility")).toBe(visibility);
};

const visibilityWrites = (map: MapTestEngine, ids: string[]) => ({
  show: map.showLayers.mock.calls
    .filter(([written]) => written.some((id) => ids.includes(id)))
    .map(([written]) => written),
  hide: map.hideLayers.mock.calls
    .filter(([written]) => written.some((id) => ids.includes(id)))
    .map(([written]) => written),
});

const setSourceContent = (
  store: Store,
  source: TemporarySourceId,
  assetId: number | null,
) => {
  if (source === "ephemeral") {
    store.set(
      ephemeralStateAtom,
      assetId === null
        ? { type: "none" }
        : { type: "hglProfile", hoveredNodeId: assetId },
    );
  } else if (source === "asset-hover") {
    store.set(hoveredAssetIdAtom, assetId);
  } else {
    store.set(
      highlightsAtom,
      assetId === null
        ? []
        : [
            {
              type: "marker",
              coordinates: assetId === IDS.J1 ? FIRST : SECOND,
            },
          ],
    );
  }
};
