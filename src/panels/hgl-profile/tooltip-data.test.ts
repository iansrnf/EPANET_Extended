import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { ProfileLink, ProfilePoint, TerrainPoint } from "./chart-data";
import {
  getTooltipContent,
  interpolateTerrain,
  interpolatePressure,
} from "./tooltip-data";
import { buildPathSegments } from "./path-position";

const junction = (
  nodeId: number,
  cumulativeLength: number,
  overrides: Partial<ProfilePoint> = {},
): ProfilePoint => ({
  nodeId,
  nodeType: "junction",
  cumulativeLength,
  elevation: 0,
  head: null,
  pressure: null,
  label: `J${nodeId}`,
  coordinates: [0, 0],
  ...overrides,
});

const pipe = (
  linkId: number,
  startLength: number,
  endLength: number,
): ProfileLink => ({
  linkId,
  type: "pipe",
  status: "open",
  isActive: true,
  startLength,
  endLength,
  midLength: (startLength + endLength) / 2,
  label: `P${linkId}`,
  reversed: false,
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

describe("interpolatePressure", () => {
  it("returns the midpoint pressure between two nodes", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      junction(IDS.J1, 0, { pressure: 50 }),
      junction(IDS.J2, 100, { pressure: 30 }),
    ];

    expect(interpolatePressure(50, points)).toBe(40);
  });

  it("returns null when an adjacent point has null pressure", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      junction(IDS.J1, 0, { pressure: 50 }),
      junction(IDS.J2, 100, { pressure: null }),
    ];

    expect(interpolatePressure(50, points)).toBeNull();
  });

  it("returns null for x outside the points range", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      junction(IDS.J1, 0, { pressure: 50 }),
      junction(IDS.J2, 100, { pressure: 30 }),
    ];

    expect(interpolatePressure(150, points)).toBeNull();
  });
});

describe("interpolateTerrain", () => {
  it.each([
    { start: null, end: 20 },
    { start: 20, end: null },
    { start: null, end: null },
  ])(
    "does not interpolate missing elevations $start to $end",
    ({ start, end }) => {
      const terrain = [
        { cumulativeLength: 0, elevation: start },
        { cumulativeLength: 100, elevation: end },
      ];

      expect(interpolateTerrain(50, terrain)).toBeNull();
    },
  );

  it.each([
    { start: 0, end: null, x: 0, expected: 0 },
    { start: null, end: 20, x: 100, expected: 20 },
  ])("keeps the known endpoint at $x", ({ start, end, x, expected }) => {
    const terrain = [
      { cumulativeLength: 0, elevation: start },
      { cumulativeLength: 100, elevation: end },
    ];

    expect(interpolateTerrain(x, terrain)).toBe(expected);
  });
});

describe("getTooltipContent estimated", () => {
  it("follows the Mapbox terrain peak while preserving simulated HGL and pressure", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const points = [
      junction(IDS.J1, 0, { elevation: 10, head: 60, pressure: 50 }),
      junction(IDS.J2, 100, { elevation: 20, head: 40, pressure: 30 }),
    ];
    const links = [pipe(IDS.P1, 0, 100)];
    const terrain: TerrainPoint[] = [
      { cumulativeLength: 0, elevation: 30 },
      { cumulativeLength: 50, elevation: 80 },
      { cumulativeLength: 100, elevation: 40 },
    ];

    const content = getTooltipContent(50, null, points, links, terrain, true);

    expect(content.kind).toBe("estimated");
    if (content.kind !== "estimated") return;
    expect(content.pressure).toBe(40);
    expect(content.hgl).toBe(50);
    expect(content.elevation).toBe(80);
    expect(content.cumulativeLength).toBe(50);
    expect(content.linkLabel).toBe(`P${IDS.P1}`);
  });

  it("returns null pressure and hgl when hovering over a pump link", () => {
    const IDS = { J1: 1, J2: 2, Pump1: 3 } as const;
    const points = [
      junction(IDS.J1, 0, { elevation: 10, head: 60, pressure: 50 }),
      junction(IDS.J2, 100, { elevation: 10, head: 40, pressure: 30 }),
    ];
    const links = [pump(IDS.Pump1, 50)];

    const content = getTooltipContent(50, null, points, links, null, true);

    expect(content.kind).toBe("estimated");
    if (content.kind !== "estimated") return;
    expect(content.pressure).toBeNull();
    expect(content.hgl).toBeNull();
  });

  it("does not fall back to stored model elevations when Mapbox is unavailable", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const points = [
      junction(IDS.J1, 0, { elevation: 10 }),
      junction(IDS.J2, 100, { elevation: 30 }),
    ];

    const content = getTooltipContent(
      25,
      null,
      points,
      [pipe(IDS.P1, 0, 100)],
      null,
      true,
    );

    expect(content).toMatchObject({
      kind: "estimated",
      cumulativeLength: 25,
      elevation: null,
      coordinates: null,
      hgl: null,
      pressure: null,
    });
  });

  it("uses Mapbox elevation when a stored model elevation is missing", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const points = [
      junction(IDS.J1, 0, { elevation: null }),
      junction(IDS.J2, 100, { elevation: 20 }),
    ];
    const terrain: TerrainPoint[] = [
      { cumulativeLength: 0, elevation: 5 },
      { cumulativeLength: 100, elevation: 15 },
    ];

    const content = getTooltipContent(
      50,
      null,
      points,
      [pipe(IDS.P1, 0, 100)],
      terrain,
      true,
    );

    expect(content).toMatchObject({
      kind: "estimated",
      elevation: 10,
    });
  });

  it.each([
    { cursorX: 25, elevation: null },
    { cursorX: 50, elevation: 0 },
    { cursorX: 75, elevation: null },
  ])(
    "preserves terrain gaps and zero at $cursorX",
    ({ cursorX, elevation }) => {
      const IDS = { J1: 1, J2: 2, P1: 3 } as const;
      const points = [
        junction(IDS.J1, 0, { elevation: 10 }),
        junction(IDS.J2, 100, { elevation: 10 }),
      ];
      const terrain: TerrainPoint[] = [
        { cumulativeLength: 0, elevation: null },
        { cumulativeLength: 50, elevation: 0 },
        { cumulativeLength: 100, elevation: null },
      ];

      const content = getTooltipContent(
        cursorX,
        null,
        points,
        [pipe(IDS.P1, 0, 100)],
        terrain,
        true,
      );

      expect(content).toMatchObject({
        kind: "estimated",
        elevation,
      });
    },
  );

  it.each(["pump", "valve"] as const)(
    "samples the snapped %s midpoint consistently",
    (type) => {
      const IDS = { J1: 1, J2: 2, Link1: 3 } as const;
      const model = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { coordinates: [0, 0] })
        .aJunction(IDS.J2, { coordinates: [0, 1] })
        .aPipe(IDS.Link1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          length: 100,
        })
        .build();
      const pathSegments = buildPathSegments(
        {
          nodeIds: [IDS.J1, IDS.J2],
          linkIds: [IDS.Link1],
          totalLength: 100,
        },
        model.assets,
      );
      const points = [
        junction(IDS.J1, 0, { elevation: 10, head: 60, pressure: 50 }),
        junction(IDS.J2, 100, { elevation: 30, head: 80, pressure: 50 }),
      ];
      const link = { ...pipe(IDS.Link1, 0, 100), type };
      const terrain: TerrainPoint[] = [
        { cumulativeLength: 0, elevation: 20 },
        { cumulativeLength: 100, elevation: 40 },
      ];

      const content = getTooltipContent(
        48,
        { kind: "link", link, pixelX: 500 },
        points,
        [link],
        terrain,
        true,
        pathSegments,
      );

      expect(content).toMatchObject({
        kind: "estimated",
        cumulativeLength: 50,
        coordinates: [0, 0.5],
        elevation: 30,
        hgl: null,
        pressure: null,
      });
    },
  );

  it("follows a reversed bent pipe instead of interpolating node coordinates", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { coordinates: [0, 0] })
      .aJunction(IDS.J2, { coordinates: [1, 1] })
      .aPipe(IDS.P1, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        length: 100,
        coordinates: [
          [0, 0],
          [0, 1],
          [1, 1],
        ],
      })
      .build();
    const pathSegments = buildPathSegments(
      {
        nodeIds: [IDS.J2, IDS.J1],
        linkIds: [IDS.P1],
        totalLength: 100,
      },
      model.assets,
    );
    const points = [
      junction(IDS.J2, 0, { coordinates: [1, 1], elevation: 30 }),
      junction(IDS.J1, 100, { coordinates: [0, 0], elevation: 10 }),
    ];

    const content = getTooltipContent(
      25,
      null,
      points,
      [pipe(IDS.P1, 0, 100)],
      [
        { cumulativeLength: 0, elevation: 50 },
        { cumulativeLength: 100, elevation: 70 },
      ],
      true,
      pathSegments,
    );

    expect(content.kind).toBe("estimated");
    if (content.kind !== "estimated") return;
    expect(content.cumulativeLength).toBe(25);
    expect(content.elevation).toBe(55);
    expect(content.coordinates?.[0]).toBeCloseTo(0.5, 3);
    expect(content.coordinates?.[1]).toBe(1);
  });

  it("hides estimates when they are disabled", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;

    expect(
      getTooltipContent(
        50,
        null,
        [junction(IDS.J1, 0), junction(IDS.J2, 100)],
        [pipe(IDS.P1, 0, 100)],
        null,
        false,
      ),
    ).toEqual({ kind: "hidden" });
  });
});

describe("getTooltipContent node", () => {
  it("uses exact snapped node coordinates and Mapbox elevation", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const points = [
      junction(IDS.J1, 0, {
        coordinates: [120, 6],
        elevation: 0,
        head: 60,
        pressure: 50,
      }),
      junction(IDS.J2, 100, { coordinates: [121, 7], elevation: 20 }),
    ];
    const terrain: TerrainPoint[] = [
      { cumulativeLength: 0, elevation: 5 },
      { cumulativeLength: 100, elevation: 25 },
    ];

    const content = getTooltipContent(
      2,
      { kind: "node", index: 0, pixelX: 200 },
      points,
      [],
      terrain,
      false,
    );

    expect(content).toMatchObject({
      kind: "node",
      cumulativeLength: 0,
      coordinates: [120, 6],
      elevation: 5,
      hgl: 60,
      pressure: 50,
    });
  });

  it("keeps snapped node elevation unavailable without Mapbox terrain", () => {
    const IDS = { J1: 1 } as const;

    const content = getTooltipContent(
      2,
      { kind: "node", index: 0, pixelX: 200 },
      [junction(IDS.J1, 0, { elevation: 20 })],
      [],
      null,
      false,
    );

    expect(content).toMatchObject({
      kind: "node",
      elevation: null,
    });
  });
});
