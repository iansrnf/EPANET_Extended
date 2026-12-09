import { describe, expect, it, vi } from "vitest";
import { MapEngine } from "./map-engine";

vi.mock("@deck.gl/mapbox", () => ({ MapboxOverlay: class {} }));

describe("terrain overlay picking camera", () => {
  it("refreshes before picking when camera elevation changes without a move", () => {
    const { engine, renderer, overlay, position, calls, picks } = setup();

    expect(engine.pickOverlayObjects({ x: 20, y: 30 })).toBe(picks);
    expect(calls).toEqual(["sync", "pick"]);
    engine.pickOverlayObjects({ x: 20, y: 30 });
    expect(overlay._updateViewState).toHaveBeenCalledTimes(1);

    position.z = 0.003;
    engine.pickOverlayObjects({ x: 20, y: 30 });

    expect(overlay._updateViewState).toHaveBeenCalledTimes(2);
    expect(calls.slice(-2)).toEqual(["sync", "pick"]);
    expect(renderer.fire).not.toHaveBeenCalled();
  });

  it("skips ordinary 2D picking and refreshes once after terrain is disabled", () => {
    const { engine, renderer, overlay } = setup();
    renderer.getTerrain.mockReturnValue(null);

    engine.pickOverlayObjects({ x: 20, y: 30 });
    expect(overlay._updateViewState).not.toHaveBeenCalled();
    expect(renderer.getFreeCameraOptions).not.toHaveBeenCalled();

    renderer.getTerrain.mockReturnValue({
      source: "terrain",
      exaggeration: 1.5,
    });
    engine.pickOverlayObjects({ x: 20, y: 30 });
    renderer.getTerrain.mockReturnValue(null);
    engine.pickOverlayObjects({ x: 20, y: 30 });
    engine.pickOverlayObjects({ x: 20, y: 30 });

    expect(overlay._updateViewState).toHaveBeenCalledTimes(2);
    expect(renderer.getFreeCameraOptions).toHaveBeenCalledTimes(2);
  });

  it("ignores removed renderers and tolerates an unavailable overlay sync hook", () => {
    const removed = setup();
    removed.renderer.style = undefined;

    expect(removed.engine.pickOverlayObjects({ x: 20, y: 30 })).toEqual([]);
    expect(removed.renderer.getTerrain).not.toHaveBeenCalled();
    expect(removed.overlay.pickObjects).not.toHaveBeenCalled();

    const available = setup();
    Object.assign(available.overlay, { _updateViewState: undefined });
    expect(available.engine.pickOverlayObjects({ x: 20, y: 30 })).toBe(
      available.picks,
    );
  });
});

function setup() {
  const calls: string[] = [];
  const picks = [{ object: { id: 1 } }];
  const position = { x: 0.5, y: 0.5, z: 0.002 };
  const renderer = {
    style: {} as object | undefined,
    getTerrain: vi.fn<() => { source: string; exaggeration: number } | null>(
      () => ({ source: "terrain", exaggeration: 1.5 }),
    ),
    getFreeCameraOptions: vi.fn(() => ({ position })),
    getCenter: () => ({ lng: 0, lat: 0 }),
    getZoom: () => 16,
    getPitch: () => 60,
    getBearing: () => 0,
    getPadding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    getCanvas: () => ({
      width: 1400,
      height: 1000,
      clientWidth: 1400,
      clientHeight: 1000,
    }),
    fire: vi.fn(),
  };
  const overlay = {
    _updateViewState: vi.fn(() => {
      calls.push("sync");
    }),
    pickObjects: vi.fn(() => {
      calls.push("pick");
      return picks;
    }),
  };
  const engine = Object.create(MapEngine.prototype) as MapEngine;
  Object.assign(engine, {
    map: renderer,
    overlay,
    overlayPickingCameraKey: null,
  });
  return { engine, renderer, overlay, position, calls, picks };
}
