"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import * as CM from "@radix-ui/react-context-menu";
import { useAtomValue, useSetAtom } from "jotai";
import debounce from "lodash/debounce";
import { HglProfileData } from "./chart-data";
import { ProfileContextMenu } from "./profile-context-menu";
import {
  X_AXIS_LABEL_MARGIN,
  Y_AXIS_LABEL_MARGIN,
  buildProfileChartOption,
  profileGridTopOffset,
} from "./chart-options";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { linkSymbologyAtom, nodeSymbologyAtom } from "src/state/map-symbology";
import { highlightsAtom } from "src/state/highlights";
import { selectionAtom } from "src/state/selection";
import { USelection } from "src/selection";
import { traceDuration } from "src/infra/with-instrumentation";
import { isDebugOn } from "src/infra/debug-mode";
import { ProfileTooltip } from "./profile-tooltip";
import { useChartCursor, type HoverMarker } from "./use-chart-cursor";
import { useChartClick } from "./use-chart-click";
import { useChartZoomToSelection } from "./use-chart-zoom-to-selection";
import { useChartWheelZoom } from "./use-chart-wheel-zoom";
import {
  buildMainPlotSeries,
  ELEVATION_COLOR,
  HGL_COLOR,
  PRESSURE_COLOR,
} from "./main-plot/series";
import { buildPressureProfile } from "./main-plot/pressure-profile";
import { computeYAxisRange } from "./main-plot/y-axis-range";
import { buildSldSeries } from "./sld/series";
import { useSldIcons } from "./sld/use-sld-icons";
import { computeSldVisibility } from "./sld/visibility";
import { panelContentStateAtom } from "src/state/panels";
import { contentStateFor } from "src/panels/panel-content-state";
import { useSetHglProfileDisplay } from "src/commands/set-hgl-profile-display";
import { HGL_PANEL_ID } from "./create-panel";
import {
  DEFAULT_PROFILE_DISPLAY_OPTIONS,
  isProfilePressureUnit,
  pressureUnitChoices,
} from "./display-options";

const STRIP_FADE_WIDTH = 24;

interface ChartContainerProps {
  data: HglProfileData;
  pathIds: number[];
}

export const ChartContainer = memo(function ChartContainer({
  data,
  pathIds,
}: ChartContainerProps) {
  const {
    points,
    links,
    hglRanges,
    terrain,
    pathSegments,
    pathHighlights,
    elevationData,
    hglData,
    terrainData,
    hglBandSegments,
    hglDropsData,
    nodePositions,
    totalLength,
    hasSimulation,
    elevationUnit,
    lengthUnit,
    pressureUnit,
    elevationDecimals,
    pressureDecimals,
    lengthDecimals,
    isUnprojected,
  } = data;

  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const linkSymbology = useAtomValue(linkSymbologyAtom);
  const nodeSymbology = useAtomValue(nodeSymbologyAtom);
  const sldIcons = useSldIcons();
  const setHighlights = useSetAtom(highlightsAtom);
  const selection = useAtomValue(selectionAtom);
  const contentStates = useAtomValue(panelContentStateAtom);
  const displayOptions = {
    ...DEFAULT_PROFILE_DISPLAY_OPTIONS,
    ...contentStateFor(contentStates, HGL_PANEL_ID, "hgl-profile"),
  };
  const setDisplayOptions = useSetHglProfileDisplay();
  const { showElevation, showHgl, showPressure } = displayOptions;
  const showHeight = showElevation || (showHgl && hasSimulation);
  const hasPressureCurve = showPressure && hasSimulation;
  const displayedPressureUnit =
    displayOptions.pressureUnit === "project"
      ? pressureUnit
      : displayOptions.pressureUnit;

  const linkColor = linkSymbology.defaults.color;
  const nodeColor = nodeSymbology.defaults.color;
  const [labelColor, setLabelColor] = useState("#e5e7eb");

  const selectedIds = useMemo(
    () => new Set<number>(USelection.getAssetIds(selection)),
    [selection],
  );

  const setHoverHighlight = useCallback(
    (marker: HoverMarker | null) => {
      if (!marker) {
        setHighlights([]);
        return;
      }
      setHighlights([
        ...pathHighlights,
        {
          type: "marker",
          coordinates: marker.coordinates,
          nodeType: marker.nodeType,
          linkType: marker.linkType,
        },
      ]);
    },
    [setHighlights, pathHighlights],
  );

  const yAxisRange = useMemo(
    () =>
      computeYAxisRange({
        points,
        terrainData,
        hglRanges,
        showElevation,
        showHgl: showHgl && hasSimulation,
      }),
    [points, terrainData, hglRanges, showElevation, showHgl, hasSimulation],
  );

  const pressureProfile = useMemo(
    () =>
      buildPressureProfile(points, links, pressureUnit, displayedPressureUnit),
    [points, links, pressureUnit, displayedPressureUnit],
  );

  const sldY = (yAxisRange.min + yAxisRange.max) / 2;

  const mainSeries = useMemo(
    () =>
      buildMainPlotSeries({
        points,
        elevationData,
        hglData,
        hglBandSegments,
        hglDropsData,
        hasSimulation,
        yAxisMin: yAxisRange.min,
        showElevation,
        showHgl,
        showPressure,
        pressureData: pressureProfile.data,
        pressureLabel: translate("pressure"),
        elevationLabel: translate("hglProfile.elevation"),
        hglLabel: translate("hglProfile.hgl"),
      }),
    [
      points,
      elevationData,
      hglData,
      hglBandSegments,
      hglDropsData,
      hasSimulation,
      yAxisRange.min,
      showElevation,
      showHgl,
      showPressure,
      pressureProfile.data,
      translate,
    ],
  );

  const profileGridTop = profileGridTopOffset(hasSimulation);

  const zoomRef = useRef<{ start: number; end: number }>({
    start: 0,
    end: 100,
  });
  const [zoomWindow, setZoomWindow] = useState<{ start: number; end: number }>({
    start: 0,
    end: 100,
  });
  const [settledZoom, setSettledZoom] = useState<{
    start: number;
    end: number;
  }>({ start: 0, end: 100 });
  const debouncedSetSettled = useMemo(
    () => debounce(setSettledZoom, 200, { leading: false, trailing: true }),
    [],
  );
  useEffect(() => () => debouncedSetSettled.cancel(), [debouncedSetSettled]);

  const [fadeBounds, setFadeBounds] = useState<{
    left: number;
    right: number;
    top: number;
    height: number;
    stripWidth: number;
    mainLeft: number;
    mainBottom: number;
    chartWidth: number;
  } | null>(null);

  const sldVisibility = useMemo(
    () =>
      computeSldVisibility({
        points,
        links,
        zoomStart: settledZoom.start,
        zoomEnd: settledZoom.end,
        totalLength,
        stripPixelWidth: fadeBounds?.stripWidth ?? null,
      }),
    [
      points,
      links,
      settledZoom.start,
      settledZoom.end,
      totalLength,
      fadeBounds?.stripWidth,
    ],
  );

  const sldSeries = useMemo(
    () =>
      buildSldSeries({
        points,
        links,
        sldY,
        pipeColor: linkColor,
        nodeColor,
        sldIcons,
        selectedIds,
        visibility: sldVisibility,
        translate,
        labelColor,
        labelViewportWidth: fadeBounds?.chartWidth,
      }),
    [
      points,
      links,
      sldY,
      linkColor,
      nodeColor,
      sldIcons,
      selectedIds,
      sldVisibility,
      translate,
      labelColor,
      fadeBounds?.chartWidth,
    ],
  );

  const elevationUnitLabel = translateUnit(elevationUnit);
  const lengthUnitLabel = translateUnit(lengthUnit);
  const pressureUnitLabel = translateUnit(displayedPressureUnit);
  const unitLabel = elevationUnitLabel;

  const option: EChartsOption = useMemo(
    () =>
      traceDuration("DEBUG PROFILE_CHART:option", () =>
        buildProfileChartOption({
          series: [...mainSeries, ...sldSeries],
          xTickPositions: nodePositions,
          xMax: totalLength,
          yMin: yAxisRange.min,
          yMax: yAxisRange.max,
          yInterval: yAxisRange.interval,
          profileGridTop,
          zoomStart: zoomRef.current.start,
          zoomEnd: zoomRef.current.end,
          lengthDecimals,
          elevationDecimals,
          pressureDecimals,
          pressureRange: pressureProfile.range,
          showPressure: hasPressureCurve,
          pressureUnitLabel,
          pressureLabel: translate("pressure"),
          showHeight,
        }),
      ),
    [
      mainSeries,
      sldSeries,
      nodePositions,
      totalLength,
      yAxisRange,
      profileGridTop,
      lengthDecimals,
      elevationDecimals,
      pressureDecimals,
      pressureProfile.range,
      hasPressureCurve,
      pressureUnitLabel,
      translate,
      showHeight,
    ],
  );

  const chartRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const recomputeFadeBounds = useCallback(() => {
    /* eslint-disable @typescript-eslint/no-unsafe-member-access,
       @typescript-eslint/no-unsafe-assignment,
       @typescript-eslint/no-unsafe-call */
    const chart = chartRef.current;
    if (!chart || totalLength <= 0) {
      setFadeBounds(null);
      return;
    }
    const model = chart.getModel?.();
    const stripRect = model
      ?.getComponent?.("grid", 1)
      ?.coordinateSystem?.getRect?.();
    const mainRect = model
      ?.getComponent?.("grid", 0)
      ?.coordinateSystem?.getRect?.();
    if (!stripRect || !mainRect) return;
    const left = stripRect.x;
    const right = stripRect.x + stripRect.width;
    const top = stripRect.y;
    const height = mainRect.y + mainRect.height - top;
    const stripWidth = stripRect.width;
    const mainLeft = mainRect.x;
    const mainBottom = mainRect.y + mainRect.height;
    const chartWidth =
      containerRef.current?.clientWidth ?? stripRect.x + stripRect.width;
    setFadeBounds((prev) =>
      prev &&
      prev.left === left &&
      prev.right === right &&
      prev.top === top &&
      prev.height === height &&
      prev.stripWidth === stripWidth &&
      prev.mainLeft === mainLeft &&
      prev.mainBottom === mainBottom &&
      prev.chartWidth === chartWidth
        ? prev
        : {
            left,
            right,
            top,
            height,
            stripWidth,
            mainLeft,
            mainBottom,
            chartWidth,
          },
    );
    /* eslint-enable */
  }, [totalLength]);

  const onChartReady = useCallback((chart: any) => {
    chartRef.current = chart;
  }, []);

  const onDataZoom = useCallback(
    (params: any) => {
      /* eslint-disable @typescript-eslint/no-unsafe-member-access,
         @typescript-eslint/no-unsafe-assignment */
      const batch = params?.batch?.[0] ?? params;
      if (typeof batch?.start === "number" && typeof batch?.end === "number") {
        zoomRef.current = { start: batch.start, end: batch.end };
        setZoomWindow({ start: batch.start, end: batch.end });
        debouncedSetSettled({ start: batch.start, end: batch.end });
      }
      /* eslint-enable */
    },
    [debouncedSetSettled],
  );

  const onEvents = useMemo(
    () => ({ datazoom: onDataZoom, finished: recomputeFadeBounds }),
    [onDataZoom, recomputeFadeBounds],
  );

  const observerRef = useRef<ResizeObserver | null>(null);
  const setContainerNode = useCallback(
    (el: HTMLDivElement | null) => {
      containerRef.current = el;
      if (el) setLabelColor(getComputedStyle(el).color);
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (el && typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(() => recomputeFadeBounds());
        observer.observe(el);
        observerRef.current = observer;
      }
    },
    [recomputeFadeBounds],
  );

  const cursorState = useChartCursor({
    containerRef,
    chartRef,
    points,
    links,
    terrain,
    pathSegments,
    setHoverHighlight,
    allowEstimates: !isUnprojected,
    sldVisibility,
    showElevation,
    showHgl: showHgl && hasSimulation,
    showPressure: hasPressureCurve,
    pressureData: pressureProfile.data,
  });

  useChartClick({
    containerRef,
    chartRef,
    points,
    links,
    terrain,
    sldVisibility,
    showElevation,
    showHgl: showHgl && hasSimulation,
    showPressure: hasPressureCurve,
    pressureData: pressureProfile.data,
  });

  useChartZoomToSelection({ chartRef, zoomRef, points, links, totalLength });

  useChartWheelZoom({ containerRef, chartRef, zoomRef, totalLength });

  const [isContextMenuOpen, setIsContextMenuOpen] = useState(false);
  const onContextMenuOpenChange = useCallback(
    (open: boolean) => {
      setIsContextMenuOpen(open);
      if (open) setHighlights([]);
    },
    [setHighlights],
  );

  if (isDebugOn) {
    //eslint-disable-next-line no-console
    console.log(
      `DEBUG PROFILE_CHART:render points=${points.length} links=${links?.length ?? 0}`,
    );
  }

  const hasHiddenLeft = zoomWindow.start > 0;
  const hasHiddenRight = zoomWindow.end < 100;
  const hasTerrain = terrainData?.some(([, value]) => value !== null) ?? false;

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1 text-size-small text-subtle border-b">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={showElevation}
            onChange={(event) =>
              setDisplayOptions({ showElevation: event.currentTarget.checked })
            }
            style={{ accentColor: ELEVATION_COLOR }}
          />
          <span
            aria-hidden
            style={{ width: 16, borderTop: `2px solid ${ELEVATION_COLOR}` }}
          />
          {translate("hglProfile.elevation")}
        </label>
        <label
          className="inline-flex min-h-11 items-center gap-1.5"
          title={
            !hasSimulation
              ? translate("hglProfile.requiresSimulation")
              : undefined
          }
        >
          <input
            type="checkbox"
            checked={showHgl}
            disabled={!hasSimulation}
            onChange={(event) =>
              setDisplayOptions({ showHgl: event.currentTarget.checked })
            }
            style={{ accentColor: HGL_COLOR }}
          />
          <span
            aria-hidden
            style={{ width: 16, borderTop: `2px dotted ${HGL_COLOR}` }}
          />
          {translate("hglProfile.hgl")}
        </label>
        <label
          className="inline-flex min-h-11 items-center gap-1.5"
          title={
            !hasSimulation
              ? translate("hglProfile.pressureRequiresSimulation")
              : undefined
          }
        >
          <input
            type="checkbox"
            checked={showPressure}
            disabled={!hasSimulation}
            onChange={(event) =>
              setDisplayOptions({ showPressure: event.currentTarget.checked })
            }
            style={{ accentColor: PRESSURE_COLOR }}
          />
          <span
            aria-hidden
            style={{ width: 16, borderTop: `2px dashed ${PRESSURE_COLOR}` }}
          />
          {translate("pressure")}
        </label>
        <label className="inline-flex min-h-11 items-center gap-2">
          {translate("hglProfile.pressureUnits")}
          <select
            aria-label={translate("hglProfile.pressureUnits")}
            className="min-h-11 rounded border bg-popover px-2 text-size-small font-normal text-default"
            value={displayOptions.pressureUnit}
            onChange={(event) => {
              const unit = event.currentTarget.value;
              if (isProfilePressureUnit(unit))
                setDisplayOptions({ pressureUnit: unit });
            }}
          >
            <option value="project">
              {translate(
                "hglProfile.projectPressureUnit",
                translateUnit(pressureUnit),
              )}
            </option>
            {pressureUnitChoices.map((unit) => (
              <option key={unit} value={unit}>
                {translateUnit(unit)}
              </option>
            ))}
          </select>
        </label>
        <span className="hidden xl:inline">
          {translate("hglProfile.hoverHint")}
        </span>
        {!hasTerrain && (
          <span>
            {translate(
              isUnprojected
                ? "hglProfile.groundUnprojected"
                : terrain === null && data.terrainSamples.length > 0
                  ? "hglProfile.groundLoading"
                  : "hglProfile.groundUnavailable",
            )}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 px-4 pt-1 text-size-small text-subtle">
        <span className="font-medium text-default">
          {translate("hglProfile.networkPath")}
        </span>
        <span>{translate("hglProfile.networkPathDescription")}</span>
      </div>
      <div className="flex-1 min-h-0">
        <CM.Root modal={false} onOpenChange={onContextMenuOpenChange}>
          <CM.Trigger asChild>
            <div
              ref={setContainerNode}
              className="text-default"
              style={{
                position: "relative",
                height: "100%",
                width: "100%",
                overflow: "hidden",
              }}
            >
              <ReactECharts
                option={option}
                style={{ height: "100%", width: "100%" }}
                notMerge={true}
                onChartReady={onChartReady}
                onEvents={onEvents}
              />
              {fadeBounds && hasHiddenLeft && (
                <div
                  aria-hidden
                  className="profile-strip-fade-left"
                  style={{
                    top: fadeBounds.top,
                    left: fadeBounds.left,
                    width: STRIP_FADE_WIDTH,
                    height: fadeBounds.height,
                  }}
                />
              )}
              {fadeBounds && hasHiddenRight && (
                <div
                  aria-hidden
                  className="profile-strip-fade-right"
                  style={{
                    top: fadeBounds.top,
                    left: fadeBounds.right - STRIP_FADE_WIDTH,
                    width: STRIP_FADE_WIDTH,
                    height: fadeBounds.height,
                  }}
                />
              )}
              {fadeBounds && cursorState && !isContextMenuOpen && (
                <div
                  aria-hidden
                  className="profile-cursor-line"
                  style={{
                    top: fadeBounds.top,
                    left: cursorState.cursorX,
                    height: fadeBounds.height,
                  }}
                />
              )}
              {showHeight && fadeBounds && unitLabel && (
                <div
                  aria-hidden
                  style={{
                    position: "absolute",
                    top: fadeBounds.mainBottom + X_AXIS_LABEL_MARGIN - 2,
                    left: 0,
                    width: fadeBounds.mainLeft - Y_AXIS_LABEL_MARGIN,
                    textAlign: "right",
                    fontSize: 12,
                    lineHeight: 1,
                    color: "#374151",
                    pointerEvents: "none",
                  }}
                >
                  {unitLabel}
                </div>
              )}
              <ProfileTooltip
                state={isContextMenuOpen ? null : cursorState}
                containerRef={containerRef}
                translate={translate}
                elevationUnitLabel={elevationUnitLabel}
                pressureUnitLabel={pressureUnitLabel}
                pressureSourceUnit={pressureUnit}
                pressureDisplayUnit={displayedPressureUnit}
                showElevation={showElevation}
                showHgl={showHgl && hasSimulation}
                showPressure={hasPressureCurve}
                lengthUnitLabel={lengthUnitLabel}
                elevationDecimals={elevationDecimals}
                pressureDecimals={pressureDecimals}
                lengthDecimals={lengthDecimals}
                isUnprojected={isUnprojected}
              />
            </div>
          </CM.Trigger>
          <ProfileContextMenu pathIds={pathIds} />
        </CM.Root>
      </div>
    </div>
  );
});
