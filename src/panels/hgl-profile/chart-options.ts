import type { EChartsOption, SeriesOption } from "echarts";
import { localizeDecimal } from "@epanet-js/i18n";
import { roundToSignificantDigits } from "src/infra/rounding";
import { PRESSURE_COLOR } from "./main-plot/series";

export const STRIP_GRID_TOP = 8;
export const STRIP_GRID_HEIGHT = 60;
const STRIP_PROFILE_GAP = 8;
const SIMULATION_TOP_PADDING = 0;
const CHART_PADDING = 18;
const Y_AXIS_TICK_LENGTH = 14;
const X_AXIS_TICK_LENGTH = 8;
export const Y_AXIS_LABEL_MARGIN = 22;
export const X_AXIS_LABEL_MARGIN = 14;
const SPLIT_LINE_COLOR = "#e5e7eb";
const AXIS_POINTER_COLOR = "#9ca3af";
const PRESSURE_AXIS_NAME_GAP = 64;
const PRESSURE_AXIS_EXTRA_PADDING = 24;

export function profileGridTopOffset(hasSimulation: boolean): number {
  return (
    STRIP_GRID_TOP +
    STRIP_GRID_HEIGHT +
    STRIP_PROFILE_GAP +
    (hasSimulation ? SIMULATION_TOP_PADDING : 0)
  );
}

export type ProfileChartOptionParams = {
  series: SeriesOption[];
  xTickPositions: number[];
  xMax: number;
  yMin: number;
  yMax: number;
  yInterval: number;
  profileGridTop: number;
  zoomStart?: number;
  zoomEnd?: number;
  lengthDecimals: number;
  elevationDecimals: number;
  pressureRange?: { min: number; max: number; interval: number };
  showPressure?: boolean;
  pressureUnitLabel?: string;
  pressureLabel?: string;
  pressureDecimals?: number;
  showHeight?: boolean;
};

export function buildProfileChartOption({
  series,
  xTickPositions,
  xMax,
  yMin,
  yMax,
  yInterval,
  profileGridTop,
  zoomStart = 0,
  zoomEnd = 100,
  lengthDecimals,
  elevationDecimals,
  pressureRange,
  showPressure = false,
  pressureUnitLabel = "",
  pressureLabel = "Pressure",
  pressureDecimals = 2,
  showHeight = true,
}: ProfileChartOptionParams): EChartsOption {
  const axisPointer = {
    show: false,
    type: "line",
    snap: false,
    triggerTooltip: false,
    label: { show: false },
    lineStyle: { color: AXIS_POINTER_COLOR, width: 1, type: "dashed" },
  };

  const formatLength = (val: number) =>
    localizeDecimal(roundToSignificantDigits(val, 3), {
      decimals: lengthDecimals,
    });
  const formatElevation = (val: number) =>
    localizeDecimal(val, { decimals: elevationDecimals });
  const formatPressure = (val: number) =>
    localizeDecimal(val, { decimals: pressureDecimals });
  const resolvedPressureRange = pressureRange ?? {
    min: yMin,
    max: yMax,
    interval: yInterval,
  };
  const pressureAxisName = showPressure
    ? pressureUnitLabel
      ? `${pressureLabel} (${pressureUnitLabel})`
      : pressureLabel
    : "";
  const rightPadding =
    CHART_PADDING + (showPressure ? PRESSURE_AXIS_EXTRA_PADDING : 0);
  const buildPressureAxis = (gridIndex: number, mirrored: boolean) => {
    const color = mirrored ? "transparent" : PRESSURE_COLOR;
    return {
      gridIndex,
      type: "value" as const,
      position: "right" as const,
      show: showPressure,
      ...resolvedPressureRange,
      name: pressureAxisName,
      nameLocation: "middle" as const,
      nameGap: PRESSURE_AXIS_NAME_GAP,
      nameRotate: 90,
      nameTextStyle: { fontSize: 12, color },
      axisLine: {
        show: showPressure,
        onZero: false,
        lineStyle: { color },
      },
      axisTick: {
        show: showPressure,
        length: Y_AXIS_TICK_LENGTH,
        lineStyle: { color },
      },
      axisLabel: {
        show: showPressure,
        fontSize: 12,
        hideOverlap: true,
        margin: Y_AXIS_LABEL_MARGIN,
        color,
        formatter: formatPressure,
      },
      splitLine: {
        show: showPressure && !showHeight && !mirrored,
        lineStyle: { color: SPLIT_LINE_COLOR },
      },
    };
  };

  return {
    animation: false,
    grid: [
      {
        top: profileGridTop,
        right: rightPadding,
        bottom: CHART_PADDING,
        left: CHART_PADDING,
        containLabel: true,
      },
      {
        top: STRIP_GRID_TOP,
        height: STRIP_GRID_HEIGHT,
        right: rightPadding,
        left: CHART_PADDING,
        containLabel: true,
      },
    ],
    xAxis: [
      {
        type: "value",
        min: 0,
        max: xMax,
        splitLine: { show: true, lineStyle: { color: SPLIT_LINE_COLOR } },
        axisTick: {
          length: X_AXIS_TICK_LENGTH,
          customValues: xTickPositions,
        } as any,
        axisLabel: {
          hideOverlap: true,
          margin: X_AXIS_LABEL_MARGIN,
          customValues: xTickPositions,
          formatter: formatLength,
        } as any,
        axisPointer: axisPointer as any,
      },
      {
        gridIndex: 1,
        type: "value",
        min: 0,
        max: xMax,
        show: false,
        axisPointer: axisPointer as any,
      },
    ],
    yAxis: [
      {
        type: "value",
        min: yMin,
        max: yMax,
        interval: yInterval,
        axisLine: showHeight ? undefined : { show: false },
        axisTick: {
          length: Y_AXIS_TICK_LENGTH,
          show: showHeight ? undefined : false,
        },
        splitLine: showHeight ? undefined : { show: false },
        axisLabel: {
          show: showHeight,
          fontSize: 12,
          hideOverlap: true,
          margin: Y_AXIS_LABEL_MARGIN,
          formatter: formatElevation,
        },
      },
      {
        gridIndex: 1,
        type: "value",
        min: yMin,
        max: yMax,
        interval: yInterval,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          show: showHeight,
          fontSize: 12,
          hideOverlap: true,
          color: "transparent",
          margin: Y_AXIS_LABEL_MARGIN,
          formatter: formatElevation,
        },
      },
      buildPressureAxis(0, false),
      buildPressureAxis(1, true),
    ],
    series,
    tooltip: { show: false },
    axisPointer: {
      link: [{ xAxisIndex: [0, 1] }],
      triggerOn: "none",
    } as any,
    dataZoom: [
      {
        type: "inside",
        xAxisIndex: [0, 1],
        filterMode: "none",
        zoomOnMouseWheel: true,
        moveOnMouseMove: true,
        moveOnMouseWheel: false,
        preventDefaultMouseMove: true,
        minValueSpan: 1,
        start: zoomStart,
        end: zoomEnd,
      },
    ],
  };
}
