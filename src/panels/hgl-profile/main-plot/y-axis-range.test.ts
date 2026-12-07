import { describe, expect, it } from "vitest";
import type { ProfilePoint } from "../chart-data";
import { computeYAxisRange } from "./y-axis-range";

describe("profile Y-axis range", () => {
  it("ignores missing elevations while including terrain and HGL", () => {
    const IDS = { J1: 1 } as const;
    const range = computeYAxisRange({
      points: [point(IDS.J1, null, 150)],
      terrainData: [[0, 75]],
      hglRanges: [{ nodeId: IDS.J1, minHead: 130, maxHead: 170 }],
    });

    expect(range.min).toBe(75);
    expect(range.max).toBe(177.6);
  });

  it("keeps zero elevation in the range", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const range = computeYAxisRange({
      points: [point(IDS.J1, null), point(IDS.J2, 0, 10)],
      terrainData: null,
      hglRanges: null,
    });

    expect(range.min).toBe(0);
    expect(range.max).toBe(10.8);
  });

  it("uses the default range when no elevations or HGL are available", () => {
    const IDS = { J1: 1 } as const;

    expect(
      computeYAxisRange({
        points: [point(IDS.J1, null)],
        terrainData: [[0, null]],
        hglRanges: null,
      }),
    ).toEqual({ min: 0, max: 100, interval: 100 / 9 });
  });

  it("excludes hidden elevation points and terrain from the HGL range", () => {
    const IDS = { J1: 1 } as const;
    const range = computeYAxisRange({
      points: [point(IDS.J1, -100, 150)],
      terrainData: [
        [0, -200],
        [50, 1000],
      ],
      hglRanges: [{ nodeId: IDS.J1, minHead: 130, maxHead: 170 }],
      showElevation: false,
    });

    expect(range.min).toBe(130);
    expect(range.max).toBeCloseTo(173.2);
  });

  it("excludes hidden heads and HGL bands from the elevation range", () => {
    const IDS = { J1: 1 } as const;
    const range = computeYAxisRange({
      points: [point(IDS.J1, 10, 1000)],
      terrainData: [
        [0, 5],
        [50, 20],
      ],
      hglRanges: [{ nodeId: IDS.J1, minHead: -200, maxHead: 1500 }],
      showHgl: false,
    });

    expect(range.min).toBe(5);
    expect(range.max).toBeCloseTo(21.2);
  });

  it("uses the stable default when both curves are hidden", () => {
    const IDS = { J1: 1 } as const;

    expect(
      computeYAxisRange({
        points: [point(IDS.J1, -100, 1000)],
        terrainData: [[0, -200]],
        hglRanges: [{ nodeId: IDS.J1, minHead: -300, maxHead: 1500 }],
        showElevation: false,
        showHgl: false,
      }),
    ).toEqual({ min: 0, max: 100, interval: 100 / 9 });
  });

  it.each([
    { kind: "flat", low: 83.817, high: 83.817 },
    { kind: "nearly flat", low: 83.817, high: 83.818 },
  ])(
    "keeps $kind visible data centered in a readable range",
    ({ low, high }) => {
      const IDS = { J1: 1, J2: 2 } as const;
      const range = computeYAxisRange({
        points: [point(IDS.J1, -100, low), point(IDS.J2, -100, high)],
        terrainData: [[0, 1000]],
        hglRanges: null,
        showElevation: false,
      });

      expect(Object.values(range).every(Number.isFinite)).toBe(true);
      expect(range.interval).toBe(1 / 9);
      expect(range.max - range.min).toBeCloseTo(1);
      expect((range.max + range.min) / 2).toBeCloseTo((low + high) / 2);
      expect(range.min).toBeLessThan(low);
      expect(range.max).toBeGreaterThan(high);
    },
  );
});

function point(
  nodeId: number,
  elevation: number | null,
  head: number | null = null,
): ProfilePoint {
  return {
    nodeId,
    nodeType: "junction",
    cumulativeLength: 0,
    coordinates: [0, 0],
    label: "",
    elevation,
    head,
    pressure: null,
  };
}
