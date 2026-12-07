import type { SeriesOption } from "echarts";
import { traceDuration } from "src/infra/with-instrumentation";
import { HglBandSegment, ProfilePoint } from "../chart-data";

export const ELEVATION_COLOR = "#22c55e";
export const HGL_COLOR = "#f59e0b";
export const PRESSURE_COLOR = "#38bdf8";
const NODE_BORDER_COLOR = "#15803d";

export type BuildMainPlotSeriesParams = {
  points: ProfilePoint[];
  elevationData: [number, number | null][];
  hglData: [number, number | null][];
  hglBandSegments: HglBandSegment[][] | null;
  hglDropsData: ([number, number] | null)[];
  pressureData?: ([number, number | null] | null)[];
  hasSimulation: boolean;
  yAxisMin: number;
  showElevation?: boolean;
  showHgl?: boolean;
  showPressure?: boolean;
  elevationLabel: string;
  hglLabel: string;
  pressureLabel?: string;
};

export function buildMainPlotSeries({
  points,
  elevationData,
  hglData,
  hglBandSegments,
  hglDropsData,
  pressureData = [],
  hasSimulation,
  yAxisMin,
  showElevation = true,
  showHgl = true,
  showPressure = false,
  elevationLabel,
  hglLabel,
  pressureLabel = "Pressure",
}: BuildMainPlotSeriesParams): SeriesOption[] {
  return traceDuration("DEBUG PROFILE_CHART:mainPlotSeries", () => {
    const hasHgl = showHgl && hasSimulation;
    return [
      hasHgl ? hglBandPlot(hglBandSegments) : null,
      showElevation
        ? elevationDropsPlot(buildElevDropsData(points, yAxisMin))
        : null,
      showElevation ? elevationLinePlot(elevationData, elevationLabel) : null,
      showElevation ? elevationNodesPlot(points) : null,
      hasHgl ? hglDropsPlot(hglDropsData) : null,
      hasHgl ? hglLinePlot(hglData, hglLabel) : null,
      showPressure && hasSimulation
        ? pressureLinePlot(pressureData, pressureLabel)
        : null,
    ].filter(notNull);
  });
}

function buildElevDropsData(
  points: ProfilePoint[],
  yAxisMin: number,
): ([number, number] | null)[] {
  const result: ([number, number] | null)[] = [];
  points.forEach((p) => {
    if (p.elevation === null) return;
    result.push([p.cumulativeLength, p.elevation]);
    result.push([p.cumulativeLength, yAxisMin]);
    result.push(null);
  });
  return result;
}

function hglBandPlot(
  hglBandSegments: HglBandSegment[][] | null,
): SeriesOption | null {
  if (!hglBandSegments) return null;
  return {
    type: "custom" as const,
    name: "hglBand",
    data: hglBandSegments,
    clip: true,
    silent: true,
    tooltip: { show: false },
    z: 1,
    /* eslint-disable @typescript-eslint/no-explicit-any,
       @typescript-eslint/no-unsafe-assignment,
       @typescript-eslint/no-unsafe-call,
       @typescript-eslint/no-unsafe-member-access */
    renderItem: (params: any, api: any) => {
      const segment = hglBandSegments[params.dataIndex];
      if (!segment || segment.length < 2) return null;
      const polygon: number[][] = [];
      for (let i = 0; i < segment.length; i++) {
        polygon.push(api.coord([segment[i].x, segment[i].max]));
      }
      for (let i = segment.length - 1; i >= 0; i--) {
        polygon.push(api.coord([segment[i].x, segment[i].min]));
      }
      return {
        type: "polygon" as const,
        shape: { points: polygon },
        style: { fill: HGL_COLOR, opacity: 0.12 },
        silent: true,
      };
    },
    /* eslint-enable */
  };
}

function elevationDropsPlot(
  elevDropsData: ([number, number] | null)[],
): SeriesOption {
  return {
    type: "line" as const,
    name: "elevDrops",
    data: elevDropsData,
    lineStyle: { color: ELEVATION_COLOR, width: 1, opacity: 0.35 },
    itemStyle: { opacity: 0 },
    symbol: "none",
    connectNulls: false,
    silent: true,
    tooltip: { show: false },
  };
}

function elevationLinePlot(
  elevationData: [number, number | null][],
  label: string,
): SeriesOption {
  return {
    type: "line" as const,
    name: label,
    data: elevationData,
    lineStyle: { color: ELEVATION_COLOR, width: 1.75, type: "solid" },
    areaStyle: { color: ELEVATION_COLOR, opacity: 0.18 },
    symbol: "none",
    smooth: false,
    connectNulls: false,
  };
}

function elevationNodesPlot(points: ProfilePoint[]): SeriesOption {
  return {
    type: "scatter",
    name: "elevationNodes",
    data: points
      .filter((point) => point.elevation !== null)
      .map((point) => [point.cumulativeLength, point.elevation]),
    symbol: "circle",
    symbolSize: 5,
    itemStyle: {
      color: ELEVATION_COLOR,
      borderColor: NODE_BORDER_COLOR,
      borderWidth: 0.75,
    },
    z: 3,
    silent: true,
    tooltip: { show: false },
  };
}

function hglDropsPlot(hglDropsData: ([number, number] | null)[]): SeriesOption {
  return {
    type: "line" as const,
    name: "hglDrops",
    data: hglDropsData,
    lineStyle: { color: HGL_COLOR, width: 1.25 },
    itemStyle: { opacity: 0 },
    symbol: "none",
    connectNulls: false,
    silent: true,
    tooltip: { show: false },
  };
}

function hglLinePlot(
  hglData: [number, number | null][],
  label: string,
): SeriesOption {
  return {
    type: "line" as const,
    name: label,
    data: hglData,
    lineStyle: { color: HGL_COLOR, width: 2, type: "dotted" },
    itemStyle: { color: HGL_COLOR },
    symbol: "circle",
    symbolSize: 0,
    smooth: false,
  };
}

function notNull<T>(value: T | null): value is T {
  return value !== null;
}

function pressureLinePlot(
  pressureData: ([number, number | null] | null)[],
  label: string,
): SeriesOption {
  return {
    type: "line",
    name: label,
    xAxisIndex: 0,
    yAxisIndex: 2,
    data: pressureData,
    lineStyle: { color: PRESSURE_COLOR, width: 2, type: "dashed" },
    itemStyle: { color: PRESSURE_COLOR },
    symbol: "circle",
    symbolSize: 4,
    smooth: false,
    connectNulls: false,
  };
}
