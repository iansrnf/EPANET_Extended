import { atom } from "jotai";
import { flowAnimationColorsAtom } from "src/state/flow-animation";
import { dialogAtom } from "src/state/dialog";
import {
  hoveredLoggerIdAtom,
  loggersAtom,
  selectedLoggerIdAtom,
} from "src/state/loggers";
import { loggerPreviewAtom, type LoggerPreview } from "src/state/logger-map";
import type { Logger } from "@epanet-js/project-settings";
import type { LoggerReading } from "src/lib/logger-stream";
import { loggerReadingsAtom } from "src/state/logger-stream";
import { localeAtom } from "src/state/locale";
import { getLocale, type Locale } from "@epanet-js/i18n/locale";
import { DEFAULT_FLOW_COLORS } from "src/map/overlays/flow-animation-colors";
import type { SetOptional } from "type-fest";
import type { Sel } from "src/selection";
import {
  ILayerConfig,
  ISymbology,
  LayerConfigMap,
  SYMBOLIZATION_NONE,
} from "src/types";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "@epanet-js/map";
import type { InitialViewport } from "@epanet-js/map";
import { defaultBasemap } from "src/map/basemaps";
import {
  MapEditionsTracker,
  nullMapEditionsTracker,
} from "src/map/map-editions-tracker";
import { showGridAtom } from "src/state/map-projection";
import { memoryMetaAtom } from "src/state/map-symbology";
import type { SymbologySpec, NodeSizeConfig } from "src/map/symbology";
import { nullSymbologySpec, defaultNodeSizeConfig } from "src/map/symbology";
import { symbologyAtom, nodeSizeAtom } from "src/state/map-symbology";
import {
  simulationDerivedAtom,
  simulationResultsDerivedAtom,
  customerPointsDerivedAtom,
} from "src/state/derived-branch-state";
import { selectionAtom } from "src/state/selection";
import { hoveredAssetIdAtom } from "src/state/asset-hover";
import {
  hoveredCustomerPointIdAtom,
  hoveredZoneIdAtom,
} from "src/state/map-hover";
import {
  type EphemeralEditingState,
  ephemeralStateAtom,
  movedAssetIdsAtom,
} from "src/state/drawing";
import {
  type SimulationState,
  initialSimulationState,
  simulationStepAtom,
} from "src/state/simulation";
import { offlineAtom } from "src/state/offline";
import { mapOverlayFeaturesAtom } from "src/state/map-overlay";
import { zoneFeaturesAtom } from "src/state/zone-features";
import { zoneColorAssignmentsAtom } from "src/state/zone-color-assignments";
import { highlightsAtom, type Highlight } from "src/state/highlights";
import { USelection } from "src/selection";
import type { AssetId } from "src/hydraulic-model";
import { type CustomerPoints } from "@epanet-js/hydraulic-model";
import type { PreviewProperty } from "src/state/map-symbology";
import type { ResultsReader } from "@epanet-js/simulation";
import {
  deviceLocationAtom,
  deviceLocationViewportRequestAtom,
  type DeviceLocation,
  type DeviceLocationViewportRequest,
} from "src/state/device-location";
import {
  isMap3DAtom,
  mapCameraDraggingAtom,
  mapPitchRequestAtom,
  mapTerrainEnabledAtom,
  type MapPitchRequest,
} from "src/state/map-view";

export const mapEditionsTrackerAtom = atom<MapEditionsTracker>(
  new MapEditionsTracker(),
);

export const mapLoadingAtom = atom<boolean>(false);

export const flowAnimationEnabledAtom = atom<boolean | null>(null);

export const flowAnimationSuspendedAtom = atom(
  (get) => get(dialogAtom)?.type === "customGraph",
);

export const effectiveFlowAnimationEnabledAtom = atom((get) =>
  get(flowAnimationSuspendedAtom) ? false : get(flowAnimationEnabledAtom),
);

export const mapBackendFallbackAtom = atom<boolean>(false);

export const googleMapsSessionVersionAtom = atom(0);

export const currentZoomAtom = atom<number>(DEFAULT_ZOOM);

export const mapViewportAtom = atom<InitialViewport>({
  center: DEFAULT_CENTER,
  zoom: DEFAULT_ZOOM,
});

const defaultLayerConfigs: ILayerConfig[] = [
  {
    ...defaultBasemap,
    at: "a0",
    opacity: 1,
    tms: false,
    labelVisibility: true,
    visibility: true,
    id: "default-basemap",
  },
];

const layerConfigArrayAtom = atom<ILayerConfig[]>(defaultLayerConfigs);

export const layerConfigAtom = atom(
  (get): LayerConfigMap => {
    const arr = get(layerConfigArrayAtom);
    return new Map(arr.map((l) => [l.id, l]));
  },
  (_get, set, newMap: LayerConfigMap) => {
    set(layerConfigArrayAtom, [...newMap.values()]);
  },
);

export type CursorValue = React.CSSProperties["cursor"];
export const cursorStyleAtom = atom<CursorValue>("default");

// TODO: make this specific
type MapboxLayer = any;
export type PartialLayer = SetOptional<MapboxLayer, "createdById">;

export type StylesConfig = {
  symbology: ISymbology;
  layerConfigs: LayerConfigMap;
  previewProperty: PreviewProperty;
};

export type MapState = {
  editionsTracker: MapEditionsTracker;
  stylesConfig: StylesConfig;
  selection: Sel;
  hoveredAssetId: AssetId | null;
  hoveredCustomerPointId: number | null;
  hoveredZoneId: number | null;
  ephemeralState: EphemeralEditingState;
  symbology: SymbologySpec;
  simulation: SimulationState;
  simulationStep: number | null;
  resultsReader: ResultsReader | null;
  flowAnimationEnabled: boolean | null;
  flowAnimationColors: readonly string[];
  selectedAssetIds: Set<AssetId>;
  movedAssetIds: Set<AssetId>;
  isOffline: boolean;
  customerPoints: CustomerPoints;
  loggers: Logger[];
  selectedLoggerId: string | null;
  hoveredLoggerId: string | null;
  loggerPreview: LoggerPreview;
  loggerReadings: ReadonlyMap<string, LoggerReading>;
  loggerLocale: Locale;
  currentZoom: number;
  mapOverlayFeatures: GeoJSON.Feature[];
  zoneFeatures: GeoJSON.Feature[];
  zoneColorAssignments: Record<number, string>;
  highlights: Highlight[];
  nodeSize: NodeSizeConfig;
  deviceLocation: DeviceLocation | null;
  deviceLocationViewportRequest: DeviceLocationViewportRequest | null;
  pitchRequest: MapPitchRequest | null;
  terrainEnabled: boolean;
  tiltEnabled: boolean;
  cameraDragging: boolean;
};

export const nullMapState: MapState = {
  editionsTracker: nullMapEditionsTracker,
  stylesConfig: {
    symbology: SYMBOLIZATION_NONE,
    previewProperty: null,
    layerConfigs: new Map(),
  },
  selection: USelection.none(),
  hoveredAssetId: null,
  hoveredCustomerPointId: null,
  hoveredZoneId: null,
  ephemeralState: { type: "none" },
  symbology: nullSymbologySpec,
  simulation: initialSimulationState,
  simulationStep: null,
  resultsReader: null,
  flowAnimationEnabled: null,
  flowAnimationColors: DEFAULT_FLOW_COLORS,
  selectedAssetIds: new Set(),
  movedAssetIds: new Set(),
  isOffline: false,
  customerPoints: new Map(),
  loggers: [],
  selectedLoggerId: null,
  hoveredLoggerId: null,
  loggerPreview: null,
  loggerReadings: new Map<string, LoggerReading>(),
  loggerLocale: getLocale(),
  currentZoom: DEFAULT_ZOOM,
  mapOverlayFeatures: [],
  zoneFeatures: [],
  zoneColorAssignments: {},
  highlights: [],
  nodeSize: defaultNodeSizeConfig,
  deviceLocation: null,
  deviceLocationViewportRequest: null,
  pitchRequest: null,
  terrainEnabled: false,
  tiltEnabled: false,
  cameraDragging: false,
} as const;

export const stylesConfigAtom = atom<StylesConfig>((get) => {
  const isGridOn = get(showGridAtom);
  const layerConfigs = isGridOn ? new Map() : get(layerConfigAtom);
  const { symbology, label } = get(memoryMetaAtom);

  if (
    [...layerConfigs.values()].some(
      (layer) => layer.type === "GOOGLE" && layer.visibility,
    )
  ) {
    get(googleMapsSessionVersionAtom);
  }

  return {
    symbology: symbology || SYMBOLIZATION_NONE,
    previewProperty: label,
    layerConfigs,
  };
});

const selectedAssetIdsSetAtom = atom(
  (get) => new Set(USelection.getAssetIds(get(selectionAtom))),
);

export const mapStateDerivedAtom = atom<MapState>((get) => {
  const editionsTracker = get(mapEditionsTrackerAtom);
  const stylesConfig = get(stylesConfigAtom);
  const selection = get(selectionAtom);
  const ephemeralState = get(ephemeralStateAtom);
  const symbology = get(symbologyAtom);
  const simulation = get(simulationDerivedAtom);
  const simulationStep = get(simulationStepAtom);
  const resultsReader = get(simulationResultsDerivedAtom);
  const customerPoints = get(customerPointsDerivedAtom);
  const currentZoom = get(currentZoomAtom);
  const selectedAssetIds = get(selectedAssetIdsSetAtom);

  const movedAssetIds = get(movedAssetIdsAtom);
  const isOffline = get(offlineAtom);
  const mapOverlayFeatures = get(mapOverlayFeaturesAtom);
  const zoneFeatures = get(zoneFeaturesAtom);
  const zoneColorAssignments = get(zoneColorAssignmentsAtom);
  const highlights = get(highlightsAtom);
  const nodeSize = get(nodeSizeAtom);
  const deviceLocation = get(deviceLocationAtom);
  const deviceLocationViewportRequest = get(deviceLocationViewportRequestAtom);

  return {
    editionsTracker,
    stylesConfig,
    selection,
    hoveredAssetId: get(hoveredAssetIdAtom),
    hoveredCustomerPointId: get(hoveredCustomerPointIdAtom),
    hoveredZoneId: get(hoveredZoneIdAtom),
    ephemeralState,
    symbology,
    simulation,
    simulationStep,
    resultsReader,
    flowAnimationEnabled: get(effectiveFlowAnimationEnabledAtom),
    flowAnimationColors: get(flowAnimationColorsAtom),
    selectedAssetIds,
    movedAssetIds,
    isOffline,
    customerPoints,
    loggers: get(loggersAtom),
    selectedLoggerId: get(selectedLoggerIdAtom),
    hoveredLoggerId: get(hoveredLoggerIdAtom),
    loggerPreview: get(loggerPreviewAtom),
    loggerReadings: get(loggerReadingsAtom),
    loggerLocale: get(localeAtom),
    currentZoom,
    mapOverlayFeatures,
    zoneFeatures,
    zoneColorAssignments,
    highlights,
    nodeSize,
    deviceLocation,
    deviceLocationViewportRequest,
    pitchRequest: get(mapPitchRequestAtom),
    terrainEnabled: !get(showGridAtom) && get(mapTerrainEnabledAtom),
    tiltEnabled: !get(showGridAtom) && get(isMap3DAtom),
    cameraDragging: !get(showGridAtom) && get(mapCameraDraggingAtom),
  };
});
