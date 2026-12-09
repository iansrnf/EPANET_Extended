import type { AccessorContext, Layer } from "@deck.gl/core";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { MapEngine } from "@epanet-js/map";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TERRAIN_SOURCE_ID } from "../terrain";
import {
  applyCustomerPointsStyles,
  buildConnectCustomerPointsPreviewOverlay,
  buildCustomerPointHoverOverlay,
  buildCustomerPointsHighlightOverlay,
  buildCustomerPointsOverlay,
  buildCustomerPointsSelectionOverlay,
  buildMovingCustomerPointOverlay,
  updateCustomerPointsOverlayVisibility,
  type CustomerPointsOverlay,
} from "./customer-points";
import { CustomerPointTerrain } from "./customer-point-terrain";

type Point = { coordinates: [number, number]; shifted?: [number, number] };
type SourceEvent = {
  sourceId: string;
  sourceDataType?: string;
  coord?: { canonical: { z: number; x: number; y: number } };
};
const IDS = { J1: 1, J2: 2, PIPE: 3, CP1: 4, CP2: 5 } as const;
const instances: CustomerPointTerrain[] = [];
const WORLD_TILE = { canonical: { z: 0, x: 0, y: 0 } };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const instance of instances) instance.destroy();
  instances.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("customer point terrain", () => {
  it("samples lazily and shares zero and negative heights by coordinate", () => {
    const { terrain, query } = setup();
    query.mockReturnValueOnce(0).mockReturnValueOnce(-5);
    const data: Point[] = [
      { coordinates: [0, 0] },
      { coordinates: [0, 0] },
      { coordinates: [2, 1] },
    ];
    const source = points(data);
    const [layer] = terrain.updateLayers([source], true);

    expect(query).not.toHaveBeenCalled();
    expect(read(layer, "getPosition", 0)).toEqual([0, 0, 0.3]);
    expect(read(layer, "getPosition", 1)).toEqual([0, 0, 0.3]);
    expect(read(layer, "getPosition", 2)).toEqual([2, 1, -4.7]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenCalledWith([0, 0], { exaggerated: true });
    expect(layer.props.data).toBe(data);
    expect(data.map((point) => point.coordinates)).toEqual([
      [0, 0],
      [0, 0],
      [2, 1],
    ]);
  });

  it("aligns points, connections, feedback and previews without changing model data", () => {
    const { terrain, query } = setup();
    query.mockReturnValue(10);
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { coordinates: [0, 0] })
      .aJunction(IDS.J2, { coordinates: [10, 0] })
      .aPipe(IDS.PIPE, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .aCustomerPoint(IDS.CP1, {
        coordinates: [2, 1],
        connection: { pipeId: IDS.PIPE, junctionId: IDS.J1, snapPoint: [2, 0] },
      })
      .aCustomerPoint(IDS.CP2, { coordinates: [4, 1] })
      .build();
    const first = model.customerPoints.get(IDS.CP1)!;
    const second = model.customerPoints.get(IDS.CP2)!;
    const layers = [
      ...buildCustomerPointsOverlay(model.customerPoints, model.assets, 18),
      ...buildCustomerPointHoverOverlay(first, 18, second),
      ...buildCustomerPointsHighlightOverlay([first], 18),
      ...buildCustomerPointsSelectionOverlay([first], true, 18),
      ...buildConnectCustomerPointsPreviewOverlay([first], [[3, 0]], 18),
      ...buildMovingCustomerPointOverlay(
        {
          type: "moveCustomerPoint",
          customerPoint: first,
          movedCoordinates: [5, 2],
          moveActivated: true,
        },
        18,
        model.assets,
      ),
    ];
    const raised = terrain.updateLayers(layers, true);
    for (const [index, source] of layers.entries()) {
      const output = raised[index];
      expect(output.props.data).toBe(source.props.data);
      expect(output.props.extensions).toBe(source.props.extensions);
      expect(output.props.pickable).toBe(source.props.pickable);
      for (const name of [
        "getPosition",
        "getSourcePosition",
        "getTargetPosition",
        "getPath",
      ]) {
        if (
          typeof (source.props as Record<string, unknown>)[name] !== "function"
        )
          continue;
        expect(read(output, name)).toEqual(lift(read(source, name), 10.3));
      }
    }
    const styled = updateCustomerPointsOverlayVisibility(
      applyCustomerPointsStyles([raised[1]], new Set([IDS.CP1]), "selected"),
      13,
    );
    const [restyled] = terrain.updateLayers(styled, true);
    expect(restyled.props.data).toBe(raised[1].props.data);
    expect(restyled.props.visible).toBe(false);
    expect(read(restyled, "getPosition")).toEqual([2, 1, 10.3]);
    expect(first.coordinates).toEqual([2, 1]);
    expect(first.snapPosition).toEqual([2, 0]);
    expect(second.coordinates).toEqual([4, 1]);
  });

  it("retries pending DEM samples and invalidates only the affected position rows", async () => {
    const { terrain, query, emit } = setup();
    query.mockReturnValue(null);
    const [layer] = terrain.updateLayers(
      [points([{ coordinates: [2, 1] }])],
      true,
    );
    const attributes = trackAttributes(layer);
    expect(read(layer, "getPosition")).toEqual([2, 1, 0.3]);
    expect(read(layer, "getPosition")).toEqual([2, 1, 0.3]);
    expect(query).toHaveBeenCalledTimes(1);

    emit({ sourceId: "unrelated", sourceDataType: "content" });
    await vi.runAllTimersAsync();
    expect(query).toHaveBeenCalledTimes(1);
    query.mockReturnValue(12);
    emit({ sourceId: TERRAIN_SOURCE_ID, sourceDataType: "content" });
    await vi.runAllTimersAsync();

    expect(read(layer, "getPosition")).toEqual([2, 1, 12.3]);
    expect(attributes.invalidate.mock.calls).toEqual([
      ["getPosition", { startRow: 0, endRow: 1 }],
    ]);
    expect(attributes.update).toHaveBeenCalledTimes(1);
    expect(attributes.redraw).toHaveBeenCalledTimes(1);
  });

  it("retains a valid height when a DEM reload temporarily returns null", async () => {
    const { terrain, query, emit } = setup();
    query.mockReturnValue(20);
    const [layer] = terrain.updateLayers(
      [points([{ coordinates: [2, 1] }])],
      true,
    );
    const attributes = trackAttributes(layer);
    expect(read(layer, "getPosition")).toEqual([2, 1, 20.3]);
    query.mockReturnValue(null);
    emit({
      sourceId: TERRAIN_SOURCE_ID,
      sourceDataType: "content",
      coord: WORLD_TILE,
    });
    await vi.runAllTimersAsync();

    expect(read(layer, "getPosition")).toEqual([2, 1, 20.3]);
    expect(attributes.invalidate).not.toHaveBeenCalled();
    query.mockReturnValue(30);
    emit({ sourceId: TERRAIN_SOURCE_ID, sourceDataType: "content" });
    await vi.runAllTimersAsync();
    expect(read(layer, "getPosition")).toEqual([2, 1, 30.3]);
    expect(attributes.invalidate).toHaveBeenCalledTimes(1);
  });

  it("updates only rows inside a changed tile and retessellates affected paths", async () => {
    const { terrain, query, emit } = setup();
    let westHeight = 0;
    query.mockImplementation(([longitude]) => (longitude < 0 ? westHeight : 0));
    const scatter = points([
      { coordinates: [-90, 30] },
      { coordinates: [90, 30] },
    ]);
    const path = new PathLayer<{ path: [number, number][] }>({
      id: "paths",
      data: [
        {
          path: [
            [-90, 30],
            [-80, 30],
          ],
        },
        {
          path: [
            [90, 30],
            [100, 30],
          ],
        },
      ],
      getPath: (row) => row.path,
    });
    const [raisedScatter, raisedPath] = terrain.updateLayers(
      [scatter, path],
      true,
    );
    const scatterAttributes = trackAttributes(raisedScatter);
    const pathAttributes = trackAttributes(raisedPath);
    for (const index of [0, 1]) {
      read(raisedScatter, "getPosition", index);
      read(raisedPath, "getPath", index);
    }
    query.mockClear();
    westHeight = 15;

    emit({
      sourceId: TERRAIN_SOURCE_ID,
      sourceDataType: "content",
      coord: { canonical: { z: 1, x: 0, y: 0 } },
    });
    await vi.runAllTimersAsync();

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.every(([[longitude]]) => longitude < 0)).toBe(true);
    expect(scatterAttributes.invalidate.mock.calls).toEqual([
      ["getPosition", { startRow: 0, endRow: 1 }],
    ]);
    expect(pathAttributes.invalidate.mock.calls).toEqual([
      ["getPath", { startRow: 0, endRow: 1 }],
    ]);
    expect(pathAttributes.changeFlags).toHaveBeenCalledWith({
      dataChanged: [{ startRow: 0, endRow: 1 }],
    });
    expect(read(raisedScatter, "getPosition", 0)).toEqual([-90, 30, 15.3]);
    expect(read(raisedScatter, "getPosition", 1)).toEqual([90, 30, 0.3]);
  });

  it("refreshes changed data, accessors and terrain styles without double wrapping", () => {
    const { terrain, query, renderer } = setup();
    query.mockReturnValue(5);
    const source = points([{ coordinates: [2, 1] }]);
    const [first] = terrain.updateLayers([source], true);
    expect(read(first, "getPosition")).toEqual([2, 1, 5.3]);
    const data: Point[] = [{ coordinates: [2, 1], shifted: [3, 2] }];
    const changed = source.clone({
      data,
      getPosition: (point: Point) => point.shifted!,
    });
    query.mockReturnValue(12);
    const [second] = terrain.updateLayers([changed], true);
    expect(second.props.data).toBe(data);
    expect(read(second, "getPosition")).toEqual([3, 2, 12.3]);
    const [restyled] = terrain.updateLayers(
      [second.clone({ opacity: 0.5 })],
      true,
    );
    expect(read(restyled, "getPosition")).toEqual([3, 2, 12.3]);
    expect(restyled.props.opacity).toBe(0.5);
    renderer.getTerrain.mockReturnValue({
      source: "replacement-dem",
      exaggeration: 2,
    });
    query.mockReturnValue(24);
    const [newStyle] = terrain.updateLayers([restyled], true);
    expect(read(newStyle, "getPosition")).toEqual([3, 2, 24.3]);
    expect(data[0].coordinates).toEqual([2, 1]);
    expect(data[0].shifted).toEqual([3, 2]);
  });

  it("returns original positions in 2D and refreshes GPU triggers across roundtrips", () => {
    const { terrain, query } = setup();
    query.mockReturnValue(8);
    const data: Point[] = [{ coordinates: [2, 1] }];
    const [flat] = terrain.updateLayers([points(data)], false);
    const [raised] = terrain.updateLayers([flat], true);
    expect(read(raised, "getPosition")).toEqual([2, 1, 8.3]);
    const calls = query.mock.calls.length;
    const [flatAgain] = terrain.updateLayers([raised], false);
    expect(flatAgain.props.data).toBe(data);
    expect(read(flatAgain, "getPosition")).toBe(data[0].coordinates);
    expect(query).toHaveBeenCalledTimes(calls);
    expect(flatAgain.props.updateTriggers.getPosition).not.toEqual(
      raised.props.updateTriggers.getPosition,
    );
    const [raisedAgain] = terrain.updateLayers([flatAgain], true);
    expect(read(raisedAgain, "getPosition")).toEqual([2, 1, 8.3]);
    expect(raisedAgain.props.data).toBe(data);
  });

  it("removes DEM listeners and cancels pending work when destroyed", async () => {
    const { terrain, query, emit, renderer } = setup();
    query.mockReturnValue(null);
    const [layer] = terrain.updateLayers(
      [points([{ coordinates: [2, 1] }])],
      true,
    );
    read(layer, "getPosition");
    emit({ sourceId: TERRAIN_SOURCE_ID, sourceDataType: "content" });
    expect(vi.getTimerCount()).toBe(1);

    terrain.destroy();
    terrain.destroy();
    emit({ sourceId: TERRAIN_SOURCE_ID, sourceDataType: "content" });
    await vi.runAllTimersAsync();

    expect(query).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(renderer.off).toHaveBeenCalledTimes(1);
    expect(renderer.off).toHaveBeenCalledWith(
      "sourcedata",
      renderer.on.mock.calls[0][1],
    );
  });
});

const setup = () => {
  const listeners = new Map<string, Set<(event: SourceEvent) => void>>();
  const query = vi
    .fn<
      (position: number[], options: { exaggerated: boolean }) => number | null
    >()
    .mockReturnValue(0);
  const renderer = {
    queryTerrainElevation: query,
    getTerrain: vi.fn(() => ({ source: TERRAIN_SOURCE_ID, exaggeration: 1.5 })),
    on: vi.fn((name: string, listener: (event: SourceEvent) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(listener);
    }),
    off: vi.fn((name: string, listener: (event: SourceEvent) => void) => {
      listeners.get(name)?.delete(listener);
    }),
  };
  const map = { map: renderer, isAlive: () => true } as unknown as MapEngine;
  const terrain = new CustomerPointTerrain(map);
  instances.push(terrain);
  return {
    terrain,
    renderer,
    query,
    emit: (event: SourceEvent) => {
      for (const listener of listeners.get("sourcedata") ?? []) listener(event);
    },
  };
};

const points = (data: Point[]) =>
  new ScatterplotLayer<Point>({
    id: "customers",
    data,
    getPosition: (point) => point.coordinates,
    pickable: true,
  });

const read = (
  layer: CustomerPointsOverlay[number],
  name: string,
  index = 0,
): unknown => {
  const getter = (layer.props as Record<string, unknown>)[name] as (
    object: unknown,
    info: AccessorContext<unknown>,
  ) => unknown;
  const data = layer.props.data as unknown[];
  return getter(data[index], { index, data, target: [] });
};

const lift = (value: unknown, height: number): unknown => {
  const coordinates = value as number[] | number[][];
  return Array.isArray(coordinates[0])
    ? coordinates.map((position) => lift(position, height))
    : [coordinates[0], coordinates[1], height];
};

const trackAttributes = (layer: CustomerPointsOverlay[number]) => {
  const invalidate = vi.fn();
  vi.spyOn(layer, "getCurrentLayer").mockReturnValue(null);
  vi.spyOn(layer, "getAttributeManager").mockReturnValue({
    invalidate,
  } as unknown as ReturnType<Layer["getAttributeManager"]>);
  return {
    invalidate,
    update: vi.spyOn(layer, "setNeedsUpdate"),
    redraw: vi.spyOn(layer, "setNeedsRedraw"),
    changeFlags: vi.spyOn(layer, "setChangeFlags").mockImplementation(() => {}),
  };
};
