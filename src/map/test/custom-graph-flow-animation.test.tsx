import { act, cleanup, waitFor } from "@testing-library/react";
import { createStore } from "jotai";
import type { Style } from "mapbox-gl";
import type { ResultsReader, EPSResultsReader } from "src/simulation";
import { setInitialState } from "src/__helpers__/state";
import { dialogAtom } from "src/state/dialog";
import {
  effectiveFlowAnimationEnabledAtom,
  flowAnimationEnabledAtom,
  flowAnimationSuspendedAtom,
  layerConfigAtom,
  mapLoadingAtom,
} from "src/state/map";
import { simulationPlaybackAtom } from "src/state/simulation-playback";
import { simulationStepAtom } from "src/state/simulation";
import { setTimestepAtom } from "src/state/simulation-step";
import { basemaps } from "src/map/basemaps";
import type { ILayerConfig } from "src/types";
import { renderMap } from "./__helpers__/map";

type AnimationOptions = { enabled: boolean; results: ResultsReader | null };

const flows = vi.hoisted(() => ({
  instances: [] as {
    readonly active: boolean;
    suspended: boolean;
    options: AnimationOptions | null;
    setSuspended: ReturnType<typeof vi.fn>;
  }[],
}));

vi.mock("../overlays/flow-animation", () => ({
  FlowAnimation: class {
    options: AnimationOptions | null = null;
    suspended = false;
    destroyed = false;
    constructor() {
      flows.instances.push(this);
    }
    get active() {
      return !!this.options?.enabled && !this.suspended && !this.destroyed;
    }
    update = vi.fn((options: AnimationOptions) => {
      this.options = options;
    });
    setSuspended = vi.fn((suspended: boolean) => {
      this.suspended = suspended;
    });
    setCameraDragging = vi.fn();
    setColors = vi.fn();
    destroy = vi.fn(() => {
      this.destroyed = true;
    });
  },
}));

vi.mock("@deck.gl/mapbox", () => ({ MapboxOverlay: class {} }));
vi.mock("../overlays/customer-points", () => ({
  buildCustomerPointsOverlay: () => [],
  buildCustomerPointHoverOverlay: () => [],
  buildCustomerPointsHighlightOverlay: () => [],
  buildConnectCustomerPointsPreviewOverlay: () => [],
  buildMovingCustomerPointOverlay: () => [],
  applyCustomerPointsStyles: () => [],
  updateCustomerPointsOverlayVisibility: () => [],
}));

beforeEach(() => {
  flows.instances.length = 0;
  const style: Style = { version: 8, sources: {}, layers: [] };
  vi.stubGlobal("fetch", () =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(style) }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("custom graph flow suspension", () => {
  it.each([null, true, false])(
    "temporarily overrides preference %s without changing shared playback",
    (preference) => {
      const store = createStore();
      store.set(flowAnimationEnabledAtom, preference);
      store.set(simulationPlaybackAtom, {
        playbackSpeed: "auto",
        playingAtSpeedMs: 1000,
      });
      store.set(dialogAtom, { type: "customGraph" });
      expect(store.get(flowAnimationSuspendedAtom)).toBe(true);
      expect(store.get(effectiveFlowAnimationEnabledAtom)).toBe(false);
      expect(store.get(flowAnimationEnabledAtom)).toBe(preference);
      store.set(simulationStepAtom, 1);
      expect(store.get(effectiveFlowAnimationEnabledAtom)).toBe(false);

      store.set(dialogAtom, null);
      expect(store.get(flowAnimationSuspendedAtom)).toBe(false);
      expect(store.get(effectiveFlowAnimationEnabledAtom)).toBe(preference);
      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(1000);
      expect(store.get(simulationStepAtom)).toBe(1);
    },
  );

  it("pauses immediately during a pending map update and resumes the current step on close", async () => {
    const results = [{}, {}, {}, {}] as ResultsReader[];
    const getResults = vi.fn((step: number) => Promise.resolve(results[step]));
    const reader = {
      timestepCount: 4,
      reportingTimeStep: 3600,
      getResultsForTimestep: getResults,
    } as unknown as EPSResultsReader;
    const store = setInitialState({
      simulation: {
        status: "success",
        report: "",
        modelVersion: "model",
        settingsVersion: "settings",
        epsResultsReader: reader,
      },
      simulationStep: 0,
    });
    store.set(flowAnimationEnabledAtom, true);
    store.set(simulationPlaybackAtom, {
      playbackSpeed: "auto",
      playingAtSpeedMs: 1000,
    });
    const map = await renderMap(store);
    await waitFor(() => expect(flows.instances[0]?.active).toBe(true));
    const flow = flows.instances[0];
    const applyStyle = map.setStyle.getMockImplementation()!;
    let finishStyle = () => {};
    map.setStyle.mockImplementationOnce(
      (style) =>
        new Promise<void>((resolve) => {
          finishStyle = () => {
            void applyStyle(style).then(resolve);
          };
        }),
    );
    const satellite: ILayerConfig = {
      ...basemaps.satellite,
      id: "basemap",
      at: "a0",
      tms: false,
      visibility: true,
      labelVisibility: true,
    };
    act(() => store.set(layerConfigAtom, new Map([[satellite.id, satellite]])));
    await waitFor(() => expect(map.setStyle).toHaveBeenCalledTimes(2));
    expect(store.get(mapLoadingAtom)).toBe(true);

    act(() => store.set(dialogAtom, { type: "customGraph" }));
    expect(flow.suspended).toBe(true);
    expect(flow.active).toBe(false);
    act(() => store.set(setTimestepAtom, 1));
    await waitFor(() => expect(getResults).toHaveBeenCalledWith(1));
    await act(async () => {
      finishStyle();
      await Promise.resolve();
    });
    await waitFor(() => expect(flow.options).toMatchObject({ enabled: false }));
    expect(flow.active).toBe(false);

    act(() => store.set(setTimestepAtom, 2));
    await waitFor(() => expect(flow.options?.results).toBe(results[2]));
    expect(flow.active).toBe(false);
    act(() => store.set(dialogAtom, null));
    expect(flow.suspended).toBe(true);
    await waitFor(() => expect(flow.active).toBe(true));
    expect(flow.options?.results).toBe(results[2]);
    expect(flows.instances).toHaveLength(1);
    expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(1000);
    expect(store.get(simulationStepAtom)).toBe(2);
    expect(store.get(flowAnimationEnabledAtom)).toBe(true);

    cleanup();
    const suspensionCalls = flow.setSuspended.mock.calls.length;
    act(() => store.set(dialogAtom, { type: "customGraph" }));
    expect(flow.setSuspended).toHaveBeenCalledTimes(suspensionCalls);
  });
});
