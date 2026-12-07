import { describe, expect, it } from "vitest";
import type { Unit } from "@epanet-js/quantity";
import type { ProfileLink, ProfilePoint } from "../chart-types";
import {
  buildPressureProfile,
  interpolatePressureProfile,
  type PressurePlotData,
} from "./pressure-profile";

describe("pressure profile", () => {
  it("converts simulated pressure in route order independently of HGL and elevation", () => {
    const IDS = { J1: 1, J2: 2, J3: 3, P1: 4, P2: 5 } as const;
    const profile = buildPressureProfile(
      [point(IDS.J1, 0, 10), point(IDS.J2, 40, 20), point(IDS.J3, 100, null)],
      [link(IDS.P1, "pipe", 0, 40), link(IDS.P2, "pipe", 40, 100)],
      "mwc",
      "psi",
    );

    expect(profile.data).toHaveLength(3);
    expect(profile.data[0]?.[0]).toBe(0);
    expect(profile.data[0]?.[1]).toBeCloseTo(14.2229461214, 4);
    expect(profile.data[1]?.[0]).toBe(40);
    expect(profile.data[1]?.[1]).toBeCloseTo(28.4458922428, 4);
    expect(profile.data[2]).toEqual([100, null]);
  });

  it.each(["pump", "valve"] as const)(
    "breaks the pressure curve across a %s while preserving both endpoints",
    (type) => {
      const IDS = { J1: 1, J2: 2, J3: 3, Device: 4, P1: 5 } as const;
      const profile = buildPressureProfile(
        [point(IDS.J1, 0, 10), point(IDS.J2, 0, 20), point(IDS.J3, 100, 30)],
        [link(IDS.Device, type, 0, 0), link(IDS.P1, "pipe", 0, 100)],
        "psi",
        "psi",
      );

      expect(profile.data).toEqual([[0, 10], null, [0, 20], [100, 30]]);
      expect(profile.range.min).toBe(10);
      expect(profile.range.max).toBeGreaterThan(30);
    },
  );

  it("preserves zero and negative pressure and leaves unavailable values null", () => {
    const IDS = { J1: 1, J2: 2, J3: 3, J4: 4, J5: 5 } as const;
    const profile = buildPressureProfile(
      [
        point(IDS.J1, 0, 0),
        point(IDS.J2, 100, -10),
        point(IDS.J3, 200, null),
        point(IDS.J4, 300, NaN),
        point(IDS.J5, 400, Infinity),
      ],
      [],
      "psi",
      "psi",
    );

    expect(profile.data).toEqual([
      [0, 0],
      [100, -10],
      [200, null],
      [300, null],
      [400, null],
    ]);
    expect(profile.range.min).toBe(-10);
    expect(profile.range.max).toBeCloseTo(0.8);
    expect(profile.range.interval).toBeGreaterThan(0);
    expect(Object.values(profile.range).every(Number.isFinite)).toBe(true);
  });

  it.each([
    { source: null, target: "psi" },
    { source: "psi", target: null },
    { source: "m^3", target: "psi" },
  ] satisfies { source: Unit; target: Unit }[])(
    "keeps unavailable conversions from $source to $target unresolved",
    ({ source, target }) => {
      const IDS = { J1: 1 } as const;
      const profile = buildPressureProfile(
        [point(IDS.J1, 0, 10)],
        [],
        source,
        target,
      );

      expect(profile.data).toEqual([[0, null]]);
      expect(profile.range).toEqual({ min: 0, max: 100, interval: 100 / 9 });
    },
  );

  it.each([
    { low: 30, high: 30 },
    { low: 30, high: 30.001 },
  ])(
    "keeps a readable centered range for pressure $low to $high",
    ({ low, high }) => {
      const IDS = { J1: 1, J2: 2 } as const;
      const { range } = buildPressureProfile(
        [point(IDS.J1, 0, low), point(IDS.J2, 100, high)],
        [],
        "psi",
        "psi",
      );

      expect(range.max - range.min).toBeCloseTo(1);
      expect((range.min + range.max) / 2).toBeCloseTo((low + high) / 2);
      expect(range.interval).toBe(1 / 9);
      expect(range.min).toBeLessThan(low);
      expect(range.max).toBeGreaterThan(high);
      expect(Object.values(range).every(Number.isFinite)).toBe(true);
    },
  );

  it("uses a stable fallback without any points", () => {
    expect(buildPressureProfile([], [], "psi", "psi")).toEqual({
      data: [],
      range: { min: 0, max: 100, interval: 100 / 9 },
    });
  });
});

describe("pressure curve interpolation", () => {
  it("matches the converted line values at the midpoint", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const { data } = buildPressureProfile(
      [point(IDS.J1, 0, 10), point(IDS.J2, 100, 20)],
      [link(IDS.P1, "pipe", 0, 100)],
      "mwc",
      "psi",
    );

    expect(interpolatePressureProfile(50, data)).toBeCloseTo(21.3344191821, 4);
  });

  it.each(["pump", "valve"] as const)(
    "does not interpolate a %s gap but preserves endpoint values",
    (type) => {
      const IDS = { J1: 1, J2: 2, Device: 3 } as const;
      const { data } = buildPressureProfile(
        [point(IDS.J1, 0, 10), point(IDS.J2, 100, 20)],
        [link(IDS.Device, type, 0, 100)],
        "psi",
        "psi",
      );

      expect(interpolatePressureProfile(50, data)).toBeNull();
      expect(interpolatePressureProfile(0, data)).toBe(10);
      expect(interpolatePressureProfile(100, data)).toBe(20);
    },
  );

  it("keeps zero and known endpoints beside missing pressure", () => {
    const data: PressurePlotData = [
      [0, null],
      [50, 0],
      [100, null],
    ];

    expect(interpolatePressureProfile(25, data)).toBeNull();
    expect(interpolatePressureProfile(50, data)).toBe(0);
    expect(interpolatePressureProfile(75, data)).toBeNull();
    expect(interpolatePressureProfile(-1, data)).toBeNull();
    expect(interpolatePressureProfile(101, data)).toBeNull();
  });
});

function point(
  nodeId: number,
  cumulativeLength: number,
  pressure: number | null,
): ProfilePoint {
  return {
    nodeId,
    nodeType: "junction",
    cumulativeLength,
    coordinates: [0, 0],
    label: "",
    elevation: 0,
    head: 1000,
    pressure,
  };
}

function link(
  linkId: number,
  type: ProfileLink["type"],
  startLength: number,
  endLength: number,
): ProfileLink {
  return {
    linkId,
    type,
    status: "open",
    isActive: true,
    startLength,
    endLength,
    midLength: (startLength + endLength) / 2,
    label: "",
    reversed: false,
  };
}
