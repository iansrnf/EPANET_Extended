import type { HandlerContext, DragTarget } from "src/types";
import type { Sel } from "src/selection";
import { USelection } from "src/selection";
import React, {
  useRef,
  useEffect,
  useMemo,
  useState,
  useCallback,
  MutableRefObject,
  memo,
} from "react";
import clsx from "clsx";
import throttle from "lodash/throttle";
import mapboxgl /*, { LngLatBoundsLike } */ from "mapbox-gl";
import { selectionAtom } from "src/state/selection";
import { clearMapHoverAtom } from "src/state/map-hover";
import { projectSettingsAtom } from "src/state/project-settings";
import { ephemeralStateAtom, EphemeralEditingState } from "src/state/drawing";
import {
  stagingModelDerivedAtom,
  selectedAssetsDerivedAtom,
  selectedCustomerPointsDerivedAtom,
} from "src/state/derived-branch-state";
import {
  cursorStyleAtom,
  currentZoomAtom,
  mapViewportAtom,
} from "src/state/map";
import { useSetAtom, useStore } from "jotai";
import { modeAtom, Mode } from "src/state/mode";
import { MapEngine } from "@epanet-js/map";
import * as CM from "@radix-ui/react-context-menu";
import { env } from "src/lib/env-client";
import { ContextInfo, MapContextMenu } from "src/map/context-menu";
import { useModeHandlers } from "./mode-handlers";
import { wrappedFeaturesFromMapFeatures } from "src/lib/map-component-utils";
import "mapbox-gl/dist/mapbox-gl.css";
import { usePersistence } from "src/lib/persistence";
import { useAtomValue } from "jotai";
import { useHotkeys } from "src/keyboard/hotkeys";
import { useAtomCallback } from "jotai/utils";
import { isDebugAppStateOn, isDebugOn } from "src/infra/debug-mode";
import { captureWarning } from "src/infra/error-tracking";
import { useMapStateUpdates } from "./state-updates";
import { clickableLayers } from "./layers/layer";
import { BasemapSelector } from "./basemap-selector";
import { GoogleMapsAttribution } from "./google-maps-attribution";
import { DeviceLocationControl } from "./device-location-control";
import { MapCursorCoordinates } from "./cursor-coordinates";
import { FlowAnimationControl } from "./flow-animation-control";
import { NetworkReviewControl } from "./network-review-control";
import { CollectionsControl } from "./collections-control";
import { MapStylingControl } from "./map-styling-control";
import { deviceLocationNavigationRevisionAtom } from "src/state/device-location";
import { useFitToExtent } from "./use-fit-to-extent";
import { CustomMapControlClick, FIT_TO_EXTENT_CONTROL } from "@epanet-js/map";
import { Hints } from "src/components/hints";
import { useTranslate } from "src/hooks/use-translate";
import { supportEmail } from "src/global-config";
import { MapHandlers } from "@epanet-js/map";
import { useIsEditionBlocked } from "src/hooks/use-is-edition-blocked";
import { Map3DControl } from "./map-3d-control";
import { captureMapViewport } from "src/lib/map-viewport";
import {
  currentMapPitchAtom,
  isMap3DAtom,
  mapCameraDraggingAtom,
  map3DFlatteningAtom,
  mapPitchRequestAtom,
  mapPitchTransitioningAtom,
} from "src/state/map-view";
import { showGridAtom } from "src/state/map-projection";
import {
  MapCameraGestureState,
  type MapContextMenuPosition,
} from "./map-3d-gestures";
import { useOrbitMap } from "src/commands/orbit-map";
mapboxgl.accessToken = env.NEXT_PUBLIC_MAPBOX_TOKEN;

mapboxgl.setRTLTextPlugin(
  "https://api.mapbox.com/mapbox-gl-js/plugins/mapbox-gl-rtl-text/v0.2.3/mapbox-gl-rtl-text.js",
  (_err) => {
    // console.error(err);
  },
  true, // Lazy load the plugin
);

const exposeAppStateInWindow = (
  selection: Sel,
  ephemeralState: EphemeralEditingState,
) => {
  if (typeof window === "undefined") return;

  (window as any).appData = { selection };
  (window as any).appEphemeralState = ephemeralState;
};
const noop = () => null;
const debug = isDebugOn
  ? (
      e: mapboxgl.MapboxEvent<any>,
      mode: Mode,
      selection: Sel,
      dragTargetRef: MutableRefObject<DragTarget | null>,
      method: string,
    ) => {
      // eslint-disable-next-line no-console
      console.log(
        `MODE_HANDLDER@${method} ${JSON.stringify({
          event: e.type,
          mode,
          selection: USelection.describe(selection),
          dragTargetRef,
          method,
        })}`,
      );
    }
  : noop;

const MapStateUpdates = ({ map }: { map: MapEngine | null }) => {
  useMapStateUpdates(map);
  return null;
};

const MAX_CONTEXT_RESTARTS = 3;

export const MapCanvas = memo(function MapCanvas({
  setMap,
}: {
  setMap: (arg0: MapEngine | null) => void;
}) {
  const store = useStore();
  const orbitMap = useOrbitMap();
  const rep = usePersistence();
  const readViewport = useAtomCallback(
    useCallback((get) => get(mapViewportAtom), []),
  );
  const saveViewport = useAtomCallback(
    useCallback((get, set, map: mapboxgl.Map) => {
      set(mapViewportAtom, captureMapViewport(map, get(mapViewportAtom)));
    }, []),
  );
  const setCurrentPitch = useSetAtom(currentMapPitchAtom);
  const setFlattening = useSetAtom(map3DFlatteningAtom);
  const setPitchTransitioning = useSetAtom(mapPitchTransitioningAtom);
  const isGridOn = useAtomValue(showGridAtom);
  const cameraGesturesEnabled = !isGridOn;

  const selection = useAtomValue(selectionAtom);
  const { units } = useAtomValue(projectSettingsAtom);
  const ephemeralState = useAtomValue(ephemeralStateAtom);
  const setCurrentZoom = useSetAtom(currentZoomAtom);
  const setLocationNavigationRevision = useSetAtom(
    deviceLocationNavigationRevisionAtom,
  );
  const clearHover = useSetAtom(clearMapHoverAtom);
  const markMapInteraction = useCallback(() => {
    clearHover();
    setLocationNavigationRevision((revision) => revision + 1);
  }, [setLocationNavigationRevision, clearHover]);

  if (isDebugAppStateOn) exposeAppStateInWindow(selection, ephemeralState);

  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);

  // State
  const [contextInfo, setContextInfo] = useState<ContextInfo | null>(null);

  // Atom state
  const mode = useAtomValue(modeAtom);
  const cursor = useAtomValue(cursorStyleAtom);
  const isEditionBlocked = useIsEditionBlocked();
  const [initError, setInitError] = useState<boolean>(false);
  const [contextRestarts, setContextRestarts] = useState<number>(0);
  const [mapInstance, setMapInstance] = useState<MapEngine | null>(null);

  // Refs
  const mapRef: React.MutableRefObject<MapEngine | null> =
    useRef<MapEngine>(null);
  const mapDivRef = useRef<HTMLDivElement>(null);

  const dragTargetRef: React.MutableRefObject<DragTarget | null> =
    useRef<DragTarget>(null);
  const mapHandlers = useRef<MapHandlers>();
  const cameraGestureRef = useRef(new MapCameraGestureState());

  const forwardContextMenu = useCallback((position: MapContextMenuPosition) => {
    const container = mapDivRef.current;
    if (!container) return;

    container.dispatchEvent(
      new MouseEvent("contextmenu", {
        ...position,
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    );
  }, []);

  useEffect(() => {
    const gesture = cameraGestureRef.current;
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    let frame: number | null = null;
    let pendingCamera: { bearing: number; pitch: number } | null = null;
    const cancelFrame = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    };
    const flushCamera = () => {
      cancelFrame();
      const camera = pendingCamera;
      pendingCamera = null;
      if (camera && gesture.middleMouseActive) {
        orbitMap({ ...camera, reducedMotion: motionPreference.matches });
      }
    };
    const saveFinalViewport = () => {
      const map = mapRef.current;
      if (
        map?.isAlive() &&
        !map.map.isEasing() &&
        store.get(mapPitchRequestAtom)?.bearing === undefined
      )
        saveViewport(map.map);
    };
    const resetGesture = () => {
      const wasDragging = gesture.middleMouseActive;
      cancelFrame();
      pendingCamera = null;
      if (
        wasDragging &&
        store.get(mapPitchRequestAtom)?.bearing !== undefined
      ) {
        store.set(mapPitchRequestAtom, null);
      }
      gesture.reset();
      store.set(mapCameraDraggingAtom, false);
      if (wasDragging) saveFinalViewport();
    };
    const onMouseMove = (event: MouseEvent) => {
      if (
        gesture.middleMouseActive &&
        (!(event.buttons & 4) ||
          store.get(showGridAtom) ||
          store.get(map3DFlatteningAtom))
      ) {
        resetGesture();
        return;
      }
      const camera = gesture.moveMouse(event);
      if (camera) {
        event.preventDefault();
        pendingCamera = camera;
        if (frame === null) frame = window.requestAnimationFrame(flushCamera);
      }
    };
    const onMouseUp = (event: MouseEvent) => {
      const endedMiddleDrag = gesture.middleMouseActive && event.button === 1;
      if (endedMiddleDrag) {
        const camera = gesture.moveMouse(event);
        if (camera) pendingCamera = camera;
        flushCamera();
      }
      const menu = gesture.endMouse(event);
      if (!gesture.middleMouseActive) store.set(mapCameraDraggingAtom, false);
      if (endedMiddleDrag) saveFinalViewport();
      if (menu) forwardContextMenu(menu);
    };
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", resetGesture);
    window.addEventListener("pointercancel", resetGesture);
    return () => {
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", resetGesture);
      window.removeEventListener("pointercancel", resetGesture);
      resetGesture();
    };
  }, [forwardContextMenu, orbitMap, store, mapInstance, saveViewport]);

  const fitToExtent = useFitToExtent();

  const onControlClick = useCallback(
    (event: CustomMapControlClick) => {
      switch (event.name) {
        case FIT_TO_EXTENT_CONTROL:
          markMapInteraction();
          fitToExtent(event.map);
          break;
      }
    },
    [fitToExtent, markMapInteraction],
  );

  useEffect(() => {
    if (mapRef.current) return;
    if (!mapDivRef.current || !mapHandlers) return;
    if (contextRestarts > MAX_CONTEXT_RESTARTS) {
      setInitError(true);
      return;
    }

    try {
      mapRef.current = new MapEngine({
        element: mapDivRef.current,
        handlers: mapHandlers as MutableRefObject<MapHandlers>,
        onControlClick,
        onContextRestored: () => {
          if (mapRef.current?.isAlive()) saveViewport(mapRef.current.map);
          captureWarning("Map rebuilt after WebGL context was restored");
          setContextRestarts((restarts) => restarts + 1);
        },
        initialViewport: readViewport(),
        compactAttribution: true,
        attributionPosition: "top-right",
      });
      setMapInstance(mapRef.current);
      setMap(mapRef.current);
    } catch (error) {
      if (error && (error as Error).message.match(/webgl/i)) {
        setInitError(true);
        return;
      }
      throw error;
    }

    return () => {
      if (mapRef.current?.isAlive()) saveViewport(mapRef.current.map);
      setMapInstance(null);
      setMap(null);
      if (mapRef.current && "remove" in mapRef.current) {
        mapRef.current.remove();
      }
      mapRef.current = null;
    };
  }, [
    mapRef,
    mapDivRef,
    setMap,
    onControlClick,
    readViewport,
    saveViewport,
    contextRestarts,
  ]);

  useEffect(() => {
    if (!mapInstance) return;
    const map = mapInstance.map;
    const updatePitch = () => setCurrentPitch(map.getPitch());
    const startTransition = () => setPitchTransitioning(true);
    const endTransition = () => {
      updatePitch();
      setPitchTransitioning(false);
      setFlattening(false);
    };
    updatePitch();
    map.on("pitch", updatePitch);
    map.on("pitchstart", startTransition);
    map.on("pitchend", endTransition);
    return () => {
      map.off("pitch", updatePitch);
      map.off("pitchstart", startTransition);
      map.off("pitchend", endTransition);
      setPitchTransitioning(false);
      setFlattening(false);
    };
  }, [mapInstance, setCurrentPitch, setPitchTransitioning, setFlattening]);

  if (isDebugOn) (window as any).mapEngine = mapRef.current;

  const handlerContext: HandlerContext = {
    mode,
    dragTargetRef,
    hydraulicModel,
    units,
    selection,
    map: mapRef.current!,
    rep,
    readonly: isEditionBlocked,
  };

  const HANDLERS = useModeHandlers(handlerContext);

  const leftClick = 0;
  const newHandlers: MapHandlers = {
    onClick: (e: mapboxgl.MapMouseEvent) => {
      if (e.defaultPrevented || cameraGestureRef.current.clickSuppressed)
        return;
      debug(e, mode.mode, selection, dragTargetRef, "click");
      HANDLERS[mode.mode].click(e);
    },
    onMapMouseDown: (e: mapboxgl.MapMouseEvent) => {
      clearHover();
      const middleMouse = e.originalEvent.button === 1;
      const map = mapRef.current;
      if (middleMouse) {
        e.originalEvent.preventDefault();
        e.preventDefault();
      }
      if (
        cameraGestureRef.current.startMouse(
          e.originalEvent,
          !store.get(showGridAtom) &&
            !store.get(map3DFlatteningAtom) &&
            !!map?.isAlive(),
          middleMouse && map
            ? {
                bearing: map.map.getBearing(),
                pitch: store.get(isMap3DAtom) ? map.map.getPitch() : 0,
              }
            : undefined,
        )
      ) {
        if (middleMouse) store.set(mapCameraDraggingAtom, true);
        HANDLERS[mode.mode].cancelPointerGesture?.();
        return;
      }
      debug(e, mode.mode, selection, dragTargetRef, "onMapMouseDown");
      if (e.originalEvent.button === leftClick) HANDLERS[mode.mode].down(e);
    },
    onMapTouchStart: (e: mapboxgl.MapTouchEvent) => {
      clearHover();
      const alreadyNavigating = cameraGestureRef.current.touchActive;
      if (
        cameraGestureRef.current.startTouch(
          e.originalEvent.touches.length,
          cameraGesturesEnabled,
        )
      ) {
        if (!alreadyNavigating) HANDLERS[mode.mode].cancelPointerGesture?.();
        return;
      }
      debug(e, mode.mode, selection, dragTargetRef, "onMapTouchStart");
      const handler = HANDLERS[mode.mode];
      if (handler.touchstart) {
        handler.touchstart(e);
      } else {
        handler.down(e);
      }
    },
    onMapMouseUp: (e: mapboxgl.MapMouseEvent) => {
      if (cameraGestureRef.current.mouseActive) return;
      debug(e, mode.mode, selection, dragTargetRef, "onMapMouseUp");
      if (e.originalEvent.button === leftClick) HANDLERS[mode.mode].up(e);
    },
    onMapTouchEnd: (e: mapboxgl.MapTouchEvent) => {
      if (
        cameraGestureRef.current.endTouch(
          e.originalEvent.touches.length,
          e.originalEvent,
        )
      ) {
        return;
      }
      debug(e, mode.mode, selection, dragTargetRef, "onMapTouchEnd");

      const handler = HANDLERS[mode.mode];
      if (handler.touchend) {
        handler.touchend(e);
      } else {
        handler.up(e);
      }
    },
    onMapTouchMove: (e: mapboxgl.MapTouchEvent) => {
      const alreadyNavigating = cameraGestureRef.current.touchActive;
      if (
        cameraGestureRef.current.startTouch(
          e.originalEvent.touches.length,
          cameraGesturesEnabled,
        )
      ) {
        if (!alreadyNavigating) HANDLERS[mode.mode].cancelPointerGesture?.();
        return;
      }
      debug(e, mode.mode, selection, dragTargetRef, "onMapTouchMove");

      const handler = HANDLERS[mode.mode];
      if (handler.touchmove) {
        handler.touchmove(e);
      } else {
        handler.move(e);
      }
    },
    onMapMouseMove: (e: mapboxgl.MapMouseEvent) => {
      if (
        cameraGestureRef.current.mouseActive ||
        cameraGestureRef.current.touchActive
      ) {
        return;
      }
      debug(e, mode.mode, selection, dragTargetRef, "onMapMouseMove");

      HANDLERS[mode.mode].move(e);
    },
    onDoubleClick: (e: mapboxgl.MapMouseEvent) => {
      if (e.defaultPrevented || cameraGestureRef.current.clickSuppressed)
        return;
      debug(e, mode.mode, selection, dragTargetRef, "doubleClick");

      HANDLERS[mode.mode].double(e);
    },
    onMoveEnd(e: mapboxgl.MapboxEvent & mapboxgl.EventData) {
      debug(e, mode.mode, selection, dragTargetRef, "onMouseMoveEnd");
      if (!cameraGestureRef.current.middleMouseActive) saveViewport(e.target);
    },
    onMove: throttle((e: mapboxgl.MapboxEvent & mapboxgl.EventData) => {
      debug(e, mode.mode, selection, dragTargetRef, "onMove");
    }, 300),
    onZoom: (e: mapboxgl.MapBoxZoomEvent) => {
      const zoom = e.target.getZoom();
      setCurrentZoom(zoom);
    },
  };

  useHotkeys(
    ["esc"],
    () => {
      HANDLERS[mode.mode].exit();
    },
    [HANDLERS, mode],
    "EXIT MODE",
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (cameraGesturesEnabled && e.shiftKey && e.key.startsWith("Arrow"))
      ) {
        return;
      }
      const handler = HANDLERS[mode.mode];
      if (handler.keydown) {
        handler.keydown(e);
      }
    },
    [HANDLERS, mode, cameraGesturesEnabled],
  );

  const onKeyUp = useCallback(
    (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        (cameraGesturesEnabled && e.key.startsWith("Arrow"))
      ) {
        return;
      }
      const handler = HANDLERS[mode.mode];
      if (handler.keyup) {
        handler.keyup(e);
      }
    },
    [HANDLERS, mode, cameraGesturesEnabled],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onKeyDown, onKeyUp]);

  mapHandlers.current = newHandlers;

  const captureCameraContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) return;
      if (
        !cameraGesturesEnabled &&
        !cameraGestureRef.current.contextMenuHandled
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const position = cameraGestureRef.current.contextMenu(event.nativeEvent);
      if (position) forwardContextMenu(position);
    },
    [cameraGesturesEnabled, forwardContextMenu],
  );

  const onContextMenu = useAtomCallback(
    useCallback(
      (get, _set, event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
        const { assets } = get(stagingModelDerivedAtom);
        const mapDivBox = mapDivRef.current?.getBoundingClientRect();
        const map = mapRef.current;
        if (mapDivBox && map) {
          const featureUnderMouse = map.map.queryRenderedFeatures(
            [event.pageX - mapDivBox.left, event.pageY - mapDivBox.top],
            {
              layers: clickableLayers,
            },
          );

          const position = map.map
            .unproject([
              event.pageX - mapDivBox.left,
              event.pageY - mapDivBox.top,
            ])
            .toArray() as Pos2;

          const selectedAssets = get(selectedAssetsDerivedAtom);
          const selectedCustomerPoints = get(selectedCustomerPointsDerivedAtom);
          const selectedZoneIds = USelection.getZoneIds(get(selectionAtom));

          setContextInfo({
            features: wrappedFeaturesFromMapFeatures(featureUnderMouse, assets),
            position,
            selectedFeatures: selectedAssets,
            selectedCustomerPoints,
            selectedZoneIds,
          });
        }
      },
      [mapDivRef],
    ),
  );

  const onOpenChange = useCallback(
    (open: boolean) => {
      setContextInfo((contextInfo) => {
        if (!open && contextInfo) {
          return null;
        }
        return contextInfo;
      });
    },
    [setContextInfo],
  );

  const cursorStyle = useMemo(() => {
    if (cursor === "grab") return "placemark-cursor-grab";
    if (cursor === "not-allowed") return "placemark-cursor-not-allowed";
    if (cursor === "replace") return "placemark-cursor-replace";
    if (cursor === "wait") return "cursor-wait";

    if (cursor === "crosshair") return "cursor-crosshair";
    if (cursor === "crosshair-add") return "cursor-crosshair-add";
    if (cursor === "crosshair-subtract") return "cursor-crosshair-subtract";

    if (cursor === "pointer-add") return "cursor-pointer-add";
    if (cursor === "pointer-subtract") return "cursor-pointer-subtract";
    if (cursor === "pointer") return "placemark-cursor-pointer";

    if (cursor === "move") return "cursor-move";

    if (
      mode.mode !== Mode.NONE &&
      mode.mode !== Mode.BOUNDARY_TRACE_SELECT &&
      mode.mode !== Mode.UPSTREAM_TRACE_SELECT &&
      mode.mode !== Mode.DOWNSTREAM_TRACE_SELECT
    )
      return "cursor-crosshair";

    return "placemark-cursor-default";
  }, [cursor, mode]);

  if (initError) return <MapError />;

  return (
    <CM.Root modal={false} onOpenChange={onOpenChange}>
      <MapStateUpdates map={mapInstance} />
      <CM.Trigger asChild onContextMenu={onContextMenu}>
        <div
          className={clsx("w-full h-full mapboxgl-map", cursorStyle)}
          ref={mapDivRef}
          data-testid="map"
          onMouseLeave={clearHover}
          onContextMenuCapture={captureCameraContextMenu}
          onAuxClickCapture={(event) => {
            if (event.button !== 1) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onTouchCancelCapture={() => {
            cameraGestureRef.current.reset();
            HANDLERS[mode.mode].cancelPointerGesture?.();
            clearHover();
          }}
          onPointerDownCapture={markMapInteraction}
          onWheelCapture={markMapInteraction}
          onKeyDownCapture={markMapInteraction}
        ></div>
      </CM.Trigger>
      <MapContextMenu contextInfo={contextInfo} />
      <Hints />
      <BasemapSelector />
      <GoogleMapsAttribution map={mapInstance} />
      <DeviceLocationControl mapReady={mapInstance !== null} />
      <Map3DControl mapReady={mapInstance !== null} />
      <MapCursorCoordinates map={mapInstance} />
      <FlowAnimationControl />
      <NetworkReviewControl />
      <CollectionsControl />
      <MapStylingControl />
    </CM.Root>
  );
});

const MapError = () => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col items-center justify-center w-full h-full">
      <div className="flex flex-col items-start max-w-(--breakpoint-sm) p-6">
        <h3 className="text-md font-semibold text-gray-700 mb-4">
          {translate("cannotRenderMap")}
        </h3>
        <p className="text-sm mb-2">{translate("cannotRenderMapExplain")}</p>
        <p className="text-sm ">
          {translate("cannotRenderMapAction", supportEmail)}
        </p>
      </div>
    </div>
  );
};
