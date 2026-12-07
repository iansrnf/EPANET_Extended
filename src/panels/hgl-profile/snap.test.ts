import { describe, expect, it, vi } from "vitest";
import type { ProfileLink, ProfilePoint, TerrainPoint } from "./chart-data";
import { isNearMainPlotLine, pickSldSnap } from "./snap";
import {
  buildPressureProfile,
  type PressurePlotData,
} from "./main-plot/pressure-profile";

const junction = (nodeId: number, cumulativeLength: number): ProfilePoint => ({
  nodeId,
  nodeType: "junction",
  cumulativeLength,
  elevation: 0,
  head: null,
  pressure: null,
  label: `J${nodeId}`,
  coordinates: [0, 0],
});

const tank = (nodeId: number, cumulativeLength: number): ProfilePoint => ({
  nodeId,
  nodeType: "tank",
  cumulativeLength,
  elevation: 0,
  head: null,
  pressure: null,
  label: `T${nodeId}`,
  coordinates: [0, 0],
});

const reservoir = (nodeId: number, cumulativeLength: number): ProfilePoint => ({
  nodeId,
  nodeType: "reservoir",
  cumulativeLength,
  elevation: 0,
  head: null,
  pressure: null,
  label: `R${nodeId}`,
  coordinates: [0, 0],
});

const pump = (linkId: number, midLength: number): ProfileLink => ({
  linkId,
  type: "pump",
  status: "on",
  isActive: true,
  startLength: midLength - 1,
  endLength: midLength + 1,
  midLength,
  label: `Pump${linkId}`,
  reversed: false,
});

const valve = (
  linkId: number,
  midLength: number,
  valveKind: string,
): ProfileLink => ({
  linkId,
  type: "valve",
  valveKind,
  status: "active",
  isActive: true,
  startLength: midLength - 1,
  endLength: midLength + 1,
  midLength,
  label: `V${linkId}`,
  reversed: false,
});

const chartStub = {
  convertToPixel: (_axis: unknown, value: number) => value,
};

describe("profile line hit testing", () => {
  it("follows a Mapbox terrain peak instead of the node elevation chord", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      { ...junction(IDS.J1, 0), elevation: 10 },
      { ...junction(IDS.J2, 100), elevation: 20 },
    ];
    const terrain: TerrainPoint[] = [
      { cumulativeLength: 0, elevation: 30 },
      { cumulativeLength: 50, elevation: 80 },
      { cumulativeLength: 100, elevation: 40 },
    ];

    expect(isNearMainPlotLine(chartStub, 50, 80, points, terrain)).toBe(true);
    expect(isNearMainPlotLine(chartStub, 50, 15, points, terrain)).toBe(false);
  });

  it("does not hit stored node elevations when Mapbox is unavailable", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      { ...junction(IDS.J1, 0), elevation: 10 },
      { ...junction(IDS.J2, 100), elevation: 20 },
    ];

    expect(isNearMainPlotLine(chartStub, 50, 15, points, null)).toBe(false);
  });

  it.each([
    { cursorX: 25, hit: false },
    { cursorX: 50, hit: true },
    { cursorX: 75, hit: false },
  ])("preserves terrain gaps and zero at $cursorX", ({ cursorX, hit }) => {
    const IDS = { J1: 1, J2: 2 } as const;
    const terrain: TerrainPoint[] = [
      { cumulativeLength: 0, elevation: null },
      { cumulativeLength: 50, elevation: 0 },
      { cumulativeLength: 100, elevation: null },
    ];

    expect(
      isNearMainPlotLine(
        chartStub,
        cursorX,
        0,
        [junction(IDS.J1, 0), junction(IDS.J2, 100)],
        terrain,
      ),
    ).toBe(hit);
  });

  it("keeps the simulated HGL selectable without Mapbox terrain", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      { ...junction(IDS.J1, 0), head: 60 },
      { ...junction(IDS.J2, 100), head: 40 },
    ];

    expect(isNearMainPlotLine(chartStub, 50, 50, points, null)).toBe(true);
  });

  it.each([
    { showElevation: false, showHgl: true, y: 20, hit: false },
    { showElevation: false, showHgl: true, y: 80, hit: true },
    { showElevation: true, showHgl: false, y: 20, hit: true },
    { showElevation: true, showHgl: false, y: 80, hit: false },
    { showElevation: false, showHgl: false, y: 20, hit: false },
    { showElevation: false, showHgl: false, y: 80, hit: false },
  ])(
    "ignores hidden curves at $y with elevation=$showElevation HGL=$showHgl",
    ({ showElevation, showHgl, y, hit }) => {
      const IDS = { J1: 1, J2: 2 } as const;
      const points = [
        { ...junction(IDS.J1, 0), head: 70 },
        { ...junction(IDS.J2, 100), head: 90 },
      ];
      const terrain: TerrainPoint[] = [
        { cumulativeLength: 0, elevation: 10 },
        { cumulativeLength: 100, elevation: 30 },
      ];

      expect(
        isNearMainPlotLine(chartStub, 50, y, points, terrain, undefined, {
          showElevation,
          showHgl,
        }),
      ).toBe(hit);
    },
  );

  it("hits converted pressure on its own axis while both height curves are hidden", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      { ...junction(IDS.J1, 0), pressure: 10 },
      { ...junction(IDS.J2, 100), pressure: 20 },
    ];
    const { data } = buildPressureProfile(points, [], "mwc", "psi");
    const chart = {
      convertToPixel: vi.fn(
        ({ yAxisIndex }: { yAxisIndex: number }, value: number) =>
          yAxisIndex === 2 ? 100 + value * 2 : -1000,
      ),
    };

    expect(
      isNearMainPlotLine(chart, 50, 142.6688383642, points, null, undefined, {
        showElevation: false,
        showHgl: false,
        showPressure: true,
        pressureData: data,
      }),
    ).toBe(true);
    expect(chart.convertToPixel).toHaveBeenCalledOnce();
    expect(chart.convertToPixel.mock.calls[0][0]).toEqual({ yAxisIndex: 2 });
    expect(chart.convertToPixel.mock.calls[0][1]).toBeCloseTo(21.3344191821, 4);
  });

  it("does not hit pressure when its curve is hidden", () => {
    expect(
      isNearMainPlotLine(chartStub, 50, 15, [], null, undefined, {
        showElevation: false,
        showHgl: false,
        showPressure: false,
        pressureData: [
          [0, 10],
          [100, 20],
        ],
      }),
    ).toBe(false);
  });

  it.each([
    { kind: "device gap", data: [[0, 10], null, [100, 20]] },
    {
      kind: "missing pressure",
      data: [
        [0, 10],
        [100, null],
      ],
    },
    { kind: "empty pressure", data: [] },
  ] satisfies { kind: string; data: PressurePlotData }[])(
    "does not hit a pressure curve across $kind",
    ({ data }) => {
      expect(
        isNearMainPlotLine(chartStub, 50, 15, [], null, undefined, {
          showElevation: false,
          showHgl: false,
          showPressure: true,
          pressureData: data,
        }),
      ).toBe(false);
    },
  );

  it("keeps zero pressure selectable", () => {
    expect(
      isNearMainPlotLine(chartStub, 50, 0, [], null, undefined, {
        showElevation: false,
        showHgl: false,
        showPressure: true,
        pressureData: [
          [0, 0],
          [100, 0],
        ],
      }),
    ).toBe(true);
  });
});

describe("pickSldSnap priority", () => {
  it("prefers a tank over a pump within tolerance", () => {
    const result = pickSldSnap(chartStub, [tank(1, 100)], [pump(2, 102)], 101);
    expect(result?.kind).toBe("node");
    expect(result?.kind === "node" && result.index).toBe(0);
  });

  it("prefers a reservoir over a non-prv valve within tolerance", () => {
    const result = pickSldSnap(
      chartStub,
      [reservoir(1, 100)],
      [valve(2, 103, "psv")],
      102,
    );
    expect(result?.kind).toBe("node");
  });

  it("prefers a pump over a non-prv valve within tolerance", () => {
    const result = pickSldSnap(
      chartStub,
      [],
      [pump(1, 100), valve(2, 103, "psv")],
      102,
    );
    expect(result?.kind).toBe("link");
    expect(result?.kind === "link" && result.link.type).toBe("pump");
  });

  it("prefers a prv over a non-prv valve within tolerance", () => {
    const result = pickSldSnap(
      chartStub,
      [],
      [valve(1, 100, "prv"), valve(2, 102, "psv")],
      101,
    );
    expect(result?.kind).toBe("link");
    expect(result?.kind === "link" && result.link.linkId).toBe(1);
  });

  it("prefers a non-prv valve over a junction within tolerance", () => {
    const result = pickSldSnap(
      chartStub,
      [junction(1, 100)],
      [valve(2, 102, "psv")],
      101,
    );
    expect(result?.kind).toBe("link");
    expect(result?.kind === "link" && result.link.linkId).toBe(2);
  });

  it("skips junctions when their tier is hidden", () => {
    const result = pickSldSnap(chartStub, [junction(1, 100)], [], 100, {
      showJunctions: false,
      showOtherValves: true,
    });
    expect(result).toBeNull();
  });

  it("skips other valves when their tier is hidden", () => {
    const result = pickSldSnap(chartStub, [], [valve(1, 100, "psv")], 100, {
      showJunctions: true,
      showOtherValves: false,
    });
    expect(result).toBeNull();
  });

  it("still selects pumps and prvs when secondary tiers are hidden", () => {
    const result = pickSldSnap(
      chartStub,
      [],
      [pump(1, 100), valve(2, 110, "prv")],
      109,
      { showJunctions: false, showOtherValves: false },
    );
    expect(result?.kind).toBe("link");
    expect(result?.kind === "link" && result.link.type).toBe("valve");
  });

  it("returns null when nothing is within tolerance", () => {
    const result = pickSldSnap(chartStub, [tank(1, 200)], [pump(2, 250)], 100);
    expect(result).toBeNull();
  });

  it("picks the nearest within a tier when multiple are within tolerance", () => {
    const result = pickSldSnap(chartStub, [], [pump(1, 95), pump(2, 102)], 100);
    expect(result?.kind === "link" && result.link.linkId).toBe(2);
  });
});
