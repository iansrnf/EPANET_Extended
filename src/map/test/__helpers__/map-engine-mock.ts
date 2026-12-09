import mapboxgl from "mapbox-gl";
import type { GeoJSONSourceRaw, PointLike } from "mapbox-gl";
import type { MapHandlers, ClickEvent } from "@epanet-js/map";
import { Feature } from "geojson";
import { vi } from "vitest";
import { act } from "react";

// Run a map interaction and let the resulting work settle, all inside act():
// the synchronous invocation, the React renders/effects it triggers, and the
// map-sync timers (which run on setTimeout and update React state) all complete
// within the act() boundary. This keeps handlers.current fresh for the next
// action and prevents any state update from escaping act() and warning.
const settle = async (invoke: () => void, ms: number = 0): Promise<void> => {
  await act(async () => {
    invoke();
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};

type FeatureState = Record<string, string | boolean | number>;

class MapTestEngine {
  handlers: React.MutableRefObject<MapHandlers>;
  restoreContext: () => void;
  setTransformRequest = vi.fn();
  private removed = false;
  private sources: Map<string, GeoJSONSourceRaw> = new Map();
  private runtimeSources = new Map<string, mapboxgl.AnySourceData>();
  private runtimeLayers = new Map<string, mapboxgl.AnyLayer>();
  private terrain: { source: string; exaggeration?: number } | null = null;
  private dragRotationEnabled = false;
  private touchPitchEnabled = true;
  private touchRotationEnabled = true;
  private keyboardRotationEnabled = false;
  private maximumPitch = 85;
  private features: Map<string, any[]> = new Map();
  private featureStates: Map<string, Map<string, FeatureState>> = new Map();

  constructor({
    _element,
    handlers,
    onContextRestored,
  }: {
    _element: HTMLDivElement;
    handlers: React.MutableRefObject<MapHandlers>;
    onContextRestored: () => void;
  }) {
    this.handlers = handlers;
    this.restoreContext = onContextRestored;
    this.sources.set("delta-features", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    this.sources.set("main-features", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    this.sources.set("icons", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    this.sources.set("ephemeral", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }

  map = {
    dragRotate: {
      enable: vi.fn(() => {
        this.dragRotationEnabled = true;
      }),
      disable: vi.fn(() => {
        this.dragRotationEnabled = false;
      }),
      isEnabled: vi.fn(() => this.dragRotationEnabled),
      isActive: vi.fn().mockReturnValue(false),
    },
    touchPitch: {
      enable: vi.fn(() => {
        this.touchPitchEnabled = true;
      }),
      disable: vi.fn(() => {
        this.touchPitchEnabled = false;
      }),
      isEnabled: vi.fn(() => this.touchPitchEnabled),
    },
    touchZoomRotate: {
      enableRotation: vi.fn(() => {
        this.touchRotationEnabled = true;
      }),
      disableRotation: vi.fn(() => {
        this.touchRotationEnabled = false;
      }),
      isRotationEnabled: vi.fn(() => this.touchRotationEnabled),
    },
    keyboard: {
      enableRotation: vi.fn(() => {
        this.keyboardRotationEnabled = true;
      }),
      disableRotation: vi.fn(() => {
        this.keyboardRotationEnabled = false;
      }),
      isRotationEnabled: vi.fn(() => this.keyboardRotationEnabled),
    },
    setMaxPitch: vi.fn((pitch: number) => {
      this.maximumPitch = pitch;
    }),
    getMaxPitch: vi.fn(() => this.maximumPitch),
    getSource: (name: string): mapboxgl.AnySourceData | null =>
      this.runtimeSources.get(name) || this.sources.get(name) || null,
    on: vi.fn(),
    off: vi.fn(),
    once: vi.fn(),
    addControl: vi.fn(),
    addImage: vi.fn(),
    hasImage: vi.fn().mockReturnValue(false),
    getCanvas: vi.fn().mockReturnValue({ style: { cursor: "" } }),
    setStyle: vi.fn(),
    getTerrain: vi.fn(() => this.terrain),
    queryTerrainElevation: vi.fn(
      (
        _point: mapboxgl.LngLatLike,
        _options?: { exaggerated?: boolean },
      ): number | null => null,
    ),
    setTerrain: vi.fn(
      (terrain: { source: string; exaggeration?: number } | null) => {
        this.terrain = terrain;
      },
    ),
    easeTo: vi.fn(),
    isEasing: vi.fn().mockReturnValue(false),
    jumpTo: vi.fn(),
    getStyle: vi.fn().mockReturnValue({ layers: [] }),
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
    addLayer: vi.fn((layer: mapboxgl.AnyLayer, _beforeId?: string) => {
      this.runtimeLayers.set(layer.id, layer);
    }),
    addSource: vi.fn((name: string, source: mapboxgl.AnySourceData) => {
      this.runtimeSources.set(name, source);
    }),
    removeFeatureState: (
      source: { source: string; id?: string },
      key?: string,
    ) => {
      const sourceStates = this.featureStates.get(source.source);
      if (!sourceStates) return;

      if (source.id) {
        if (key) {
          const featureState = sourceStates.get(source.id) || {};
          delete featureState[key];
          sourceStates.set(source.id, featureState);
        } else {
          sourceStates.delete(source.id);
        }
      } else {
        sourceStates.clear();
      }
    },
    setFeatureState: (
      source: { source: string; id: string },
      state: FeatureState,
    ) => {
      if (!this.featureStates.has(source.source)) {
        this.featureStates.set(source.source, new Map());
      }
      this.featureStates.get(source.source)!.set(source.id, state);
    },
    getFeatureState: (source: { source: string; id: string }): FeatureState => {
      const sourceStates = this.featureStates.get(source.source);
      return sourceStates?.get(source.id) || {};
    },
    setLayoutProperty: vi.fn(
      (name: string, property: string, value: unknown) => {
        const layer = this.runtimeLayers.get(name);
        if (layer && layer.type !== "custom") {
          layer.layout = {
            ...layer.layout,
            [property]: value,
          } as typeof layer.layout;
        }
      },
    ),
    getLayoutProperty: vi.fn((name: string, property: string): unknown => {
      const layer = this.runtimeLayers.get(name);
      if (!layer || layer.type === "custom") return undefined;
      const layout = layer.layout as Record<string, unknown> | undefined;
      return layout?.[property];
    }),
    getLayer: vi.fn((name: string) => this.runtimeLayers.get(name)),
    queryRenderedFeatures: vi.fn(),
    remove: vi.fn(),
    resize: vi.fn(),
    getCenter: vi.fn().mockReturnValue({ toArray: () => [0, 0] }),
    getBounds: vi.fn().mockReturnValue({
      toArray: () => [
        [-180, -90],
        [180, 90],
      ],
    }),
    project: vi.fn().mockImplementation((lngLat: [number, number]) => ({
      x: lngLat[0] * 100,
      y: lngLat[1] * 100,
    })),
    getZoom: vi.fn().mockReturnValue(18),
    getPitch: vi.fn().mockReturnValue(0),
    getBearing: vi.fn().mockReturnValue(0),
  };

  getSource(name: string): GeoJSONSourceRaw | null {
    return this.sources.get(name) || null;
  }

  setStyle = vi.fn((style: mapboxgl.Style) => {
    this.runtimeSources.clear();
    this.runtimeLayers.clear();
    this.terrain = null;
    for (const [name, source] of Object.entries(style.sources)) {
      if (source.type === "geojson") this.sources.set(name, { ...source });
    }
    for (const layer of style.layers) {
      this.runtimeLayers.set(
        layer.id,
        layer.type === "custom"
          ? { ...layer }
          : { ...layer, layout: { ...layer.layout } },
      );
    }
    return Promise.resolve();
  });
  addIcons() {
    return Promise.resolve();
  }

  setSource(name: string, features: Feature[]): void {
    const source = this.sources.get(name);
    if (source) {
      source.data = {
        type: "FeatureCollection",
        features,
      };
    }
  }
  onNextIdle(callback: (settledCleanly: boolean) => void): void {
    callback(false);
  }
  flushSettleQueue() {}
  removeSource() {}
  showFeature(sourceName: string, featureId: string) {
    this.map.removeFeatureState(
      { source: sourceName, id: featureId },
      "hidden",
    );
  }
  hideFeature(sourceName: string, featureId: string) {
    this.map.setFeatureState(
      { source: sourceName, id: featureId },
      { hidden: true },
    );
  }
  getPrecision(): number {
    return 7;
  }
  suspendOverlayStyleReactions() {}
  resumeOverlayStyleReactions() {}
  addLayer() {}
  setLayerPaintRule() {}
  setLayerFilter() {}
  setLayerMinZoom() {}
  showLayers = vi.fn((layerIds: string[]) => {
    for (const id of layerIds)
      this.map.setLayoutProperty(id, "visibility", "visible");
  });
  hideLayers = vi.fn((layerIds: string[]) => {
    for (const id of layerIds)
      this.map.setLayoutProperty(id, "visibility", "none");
  });
  showFeatures() {}
  hideFeatures() {}
  setOverlay = vi.fn((_layers: unknown[]) => {});
  setOverlayPickingEnabled = vi.fn((_enabled: boolean) => {});
  pickOverlayObjects = vi.fn().mockReturnValue([]);
  isStyleLoaded(): boolean {
    return this.isAlive();
  }
  isAlive(): boolean {
    return !this.removed;
  }
  clearFeatureState(sourceName: string): void {
    this.map.removeFeatureState({ source: sourceName });
  }

  queryRenderedFeatures(
    _pointOrBox?: PointLike | [PointLike, PointLike],
    _options?: { layers?: string[] },
  ): Feature[] {
    return this.map.queryRenderedFeatures(_pointOrBox, _options) as Feature[];
  }

  searchNearbyRenderedFeatures({
    point,
    distance = 12,
    layers,
  }: {
    point: mapboxgl.Point;
    distance?: number;
    layers: string[];
  }): Feature[] {
    const { x, y } = point;

    const searchBox = [
      [x - distance, y - distance] as PointLike,
      [x + distance, y + distance] as PointLike,
    ] as [PointLike, PointLike];

    return this.queryRenderedFeatures(searchBox, { layers });
  }

  remove() {
    this.removed = true;
  }
  selectFeature(sourceName: string, featureId: string) {
    this.map.setFeatureState(
      { source: sourceName, id: featureId },
      { selected: "true" },
    );
  }
  unselectFeature(sourceName: string, featureId: string) {
    this.map.setFeatureState(
      { source: sourceName, id: featureId },
      { selected: "false" },
    );
  }

  getFeatureState(source: string, featureId: string): FeatureState {
    return this.map.getFeatureState({ source, id: featureId });
  }

  isFeatureHidden(source: string, featureId: string): boolean {
    const featureState = this.getFeatureState(source, featureId);
    return featureState.hidden === true;
  }

  safeResize() {}
}

// The app mocks its dependency: replace MapEngine (from @epanet-js/map) with the
// test double, keeping the lib's other exports (types, controls, constants).
vi.mock("@epanet-js/map", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@epanet-js/map")>();
  return {
    ...actual,
    MapEngine: MapTestEngine,
  };
});

export const fireMapDown = async (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): Promise<void> => {
  await settle(() => fireMapDownSync(map, clickPoint), 10);
};

export const fireMapDownSync = (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): void => {
  map.handlers.current.onMapMouseDown({
    lngLat: new mapboxgl.LngLat(clickPoint.lng, clickPoint.lat),
    point: new mapboxgl.Point(clickPoint.lng * 100, clickPoint.lat * 100),
    originalEvent: new MouseEvent("mousedown"),
    target: map.map,
    type: "mousedown",
    preventDefault: () => {},
    defaultPrevented: false,
  } as unknown as mapboxgl.MapMouseEvent);
};

export const fireMapUp = async (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): Promise<void> => {
  await settle(() => fireMapUpSync(map, clickPoint), 10);
};

export const fireMapUpSync = (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): void => {
  map.handlers.current.onMapMouseUp({
    lngLat: new mapboxgl.LngLat(clickPoint.lng, clickPoint.lat),
    point: new mapboxgl.Point(clickPoint.lng * 100, clickPoint.lat * 100),
    originalEvent: new MouseEvent("mouseup"),
    target: map.map,
    type: "mouseup",
    preventDefault: () => {},
    defaultPrevented: false,
  } as unknown as mapboxgl.MapMouseEvent);
};

export const fireMapClick = async (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): Promise<void> => {
  await settle(() => {
    fireMapDownSync(map, clickPoint);
    fireMapUpSync(map, clickPoint);
    map.handlers.current.onClick({
      lngLat: new mapboxgl.LngLat(clickPoint.lng, clickPoint.lat),
      point: new mapboxgl.Point(clickPoint.lng * 100, clickPoint.lat * 100), // Mock point coordinates
      originalEvent: new MouseEvent("click"),
      target: map.map,
      type: "click",
      preventDefault: () => {},
      defaultPrevented: false,
    } as unknown as ClickEvent);
  }, 10);
};

export const fireDoubleClick = async (
  map: MapTestEngine,
  clickPoint: { lng: number; lat: number },
): Promise<void> => {
  await settle(() => {
    map.handlers.current.onDoubleClick({
      lngLat: new mapboxgl.LngLat(clickPoint.lng, clickPoint.lat),
      point: new mapboxgl.Point(clickPoint.lng * 100, clickPoint.lat * 100), // Mock point coordinates
      originalEvent: new MouseEvent("click"),
      target: map.map,
      type: "dblclick",
      preventDefault: () => {},
      defaultPrevented: false,
    } as unknown as ClickEvent);
  }, 10);
};

export const fireMapMove = async (
  map: MapTestEngine,
  movePoint: { lng: number; lat: number },
): Promise<void> => {
  await settle(() => fireMapMoveSync(map, movePoint), 0);
};

export const fireMapMoveSync = (
  map: MapTestEngine,
  movePoint: { lng: number; lat: number },
): void => {
  map.handlers.current.onMapMouseMove({
    lngLat: new mapboxgl.LngLat(movePoint.lng, movePoint.lat),
    point: new mapboxgl.Point(movePoint.lng * 100, movePoint.lat * 100),
    originalEvent: new MouseEvent("mousemove"),
    target: map.map,
    type: "mousemove",
    preventDefault: () => {},
    defaultPrevented: false,
  } as any);
};

export const getSourceFeatures = (
  map: MapTestEngine,
  sourceName: string,
): GeoJSON.Feature[] => {
  const source = map.getSource(sourceName);
  const featureCollection = source?.data as GeoJSON.FeatureCollection;
  return featureCollection.features;
};

export const stubNoSnapping = (map: MapTestEngine) => {
  vi.mocked(map.map.queryRenderedFeatures).mockReturnValue([]);
};

export const stubSnapping = (map: MapTestEngine, featureIds: number[]) => {
  vi.mocked(map.map.queryRenderedFeatures).mockReturnValue(
    featureIds.map((id) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [0, 0] },
      id,
    })),
  );
};

export const stubSnappingOnce = (map: MapTestEngine, featureIds: number[]) => {
  vi.mocked(map.map.queryRenderedFeatures)
    .mockReturnValueOnce(
      featureIds.map((id) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [0, 0] },
        id,
      })),
    )
    .mockReturnValue([]);
};

export const getFeatureState = (
  map: MapTestEngine,
  sourceName: string,
  featureId: RawId,
): FeatureState => {
  return map.map.getFeatureState({
    source: sourceName,
    id: featureId as unknown as string,
  });
};

export type { MapTestEngine };
