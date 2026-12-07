import { describe, expect, it } from "vitest";
import type { ProfilePoint } from "../chart-data";
import { buildMainPlotSeries, type BuildMainPlotSeriesParams } from "./series";

describe("profile curve series", () => {
  it.each([
    {
      showElevation: false,
      showHgl: true,
      names: ["hglBand", "hglDrops", "HGL"],
    },
    {
      showElevation: true,
      showHgl: false,
      names: ["elevDrops", "Elevation Profile", "elevationNodes"],
    },
    { showElevation: false, showHgl: false, names: [] },
  ])(
    "keeps only visible curve groups for elevation=$showElevation HGL=$showHgl",
    ({ showElevation, showHgl, names }) => {
      const series = buildMainPlotSeries({
        ...parameters(),
        showElevation,
        showHgl,
      });

      expect(series.map((entry) => entry.name)).toEqual(names);
    },
  );

  it("excludes the full HGL group without simulation results", () => {
    const series = buildMainPlotSeries({
      ...parameters(),
      hasSimulation: false,
    });

    expect(series.map((entry) => entry.name)).toEqual([
      "elevDrops",
      "Elevation Profile",
      "elevationNodes",
    ]);
  });

  it("distinguishes the fixed curve colors while preserving terrain peaks and gaps", () => {
    const series = buildMainPlotSeries(parameters());

    expect(
      series.find((entry) => entry.name === "Elevation Profile"),
    ).toMatchObject({
      lineStyle: { color: "#22c55e", type: "solid" },
      areaStyle: { color: "#22c55e" },
      data: [
        [0, 10],
        [50, 80],
        [100, null],
      ],
      connectNulls: false,
    });
    expect(
      series.find((entry) => entry.name === "elevationNodes"),
    ).toMatchObject({
      itemStyle: { color: "#22c55e" },
      data: [[0, 10]],
    });
    expect(series.find((entry) => entry.name === "HGL")).toMatchObject({
      lineStyle: { color: "#f59e0b", type: "dotted" },
      data: [
        [0, 100],
        [100, 120],
      ],
    });
  });

  it("shows pressure independently on its own axis with its own color and preserved gaps", () => {
    const series = buildMainPlotSeries({
      ...parameters(),
      showElevation: false,
      showHgl: false,
      showPressure: true,
      pressureLabel: "Pressure (psi)",
      pressureData: [[0, 0], null, [100, 20]],
    });

    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({
      name: "Pressure (psi)",
      xAxisIndex: 0,
      yAxisIndex: 2,
      lineStyle: { color: "#38bdf8", width: 2, type: "dashed" },
      symbol: "circle",
      symbolSize: 4,
      data: [[0, 0], null, [100, 20]],
      connectNulls: false,
    });
  });

  it.each([
    { showPressure: false, hasSimulation: true },
    { showPressure: true, hasSimulation: false },
  ])(
    "hides pressure for visibility=$showPressure simulation=$hasSimulation",
    ({ showPressure, hasSimulation }) => {
      const series = buildMainPlotSeries({
        ...parameters(),
        showPressure,
        hasSimulation,
        pressureData: [
          [0, 10],
          [100, 20],
        ],
      });

      expect(series.some((entry) => entry.name === "Pressure")).toBe(false);
    },
  );
});

function parameters(): BuildMainPlotSeriesParams {
  const IDS = { J1: 1, J2: 2 } as const;
  return {
    points: [point(IDS.J1, 0, 10, 100), point(IDS.J2, 100, null, 120)],
    elevationData: [
      [0, 10],
      [50, 80],
      [100, null],
    ],
    hglData: [
      [0, 100],
      [100, 120],
    ],
    hglBandSegments: [
      [
        { x: 0, min: 90, max: 110 },
        { x: 100, min: 110, max: 130 },
      ],
    ],
    hglDropsData: [[0, 100], [0, 10], null],
    hasSimulation: true,
    yAxisMin: 0,
    elevationLabel: "Elevation Profile",
    hglLabel: "HGL",
  };
}

function point(
  nodeId: number,
  cumulativeLength: number,
  elevation: number | null,
  head: number,
): ProfilePoint {
  return {
    nodeId,
    nodeType: "junction",
    cumulativeLength,
    coordinates: [0, 0],
    label: "",
    elevation,
    head,
    pressure: null,
  };
}
