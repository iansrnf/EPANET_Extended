import { act, renderHook, waitFor } from "@testing-library/react";
import { Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { getNode } from "src/hydraulic-model";
import { setInitialState } from "src/__helpers__/state";
import * as mapboxElevations from "src/lib/elevations/mapbox-elevations";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { autoElevationsAtom } from "src/state/drawing";
import { elevationSourcesAtom } from "src/state/elevation-sources";
import { hglProfileAtom } from "src/state/hgl-profile";
import { offlineAtom } from "src/state/offline";
import { projectSettingsAtom } from "src/state/project-settings";
import { useHglProfileData } from "./chart-data";

const IDS = { J1: 1, J2: 2, P1: 3 } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("HGL Mapbox ground elevation", () => {
  it("loads with node auto-elevations off and preserves node elevations", async () => {
    const fetchElevations = vi
      .spyOn(mapboxElevations, "fetchMapboxElevations")
      .mockImplementation((points, unit) =>
        Promise.resolve(points.map(() => (unit === "ft" ? 65.62 : 20))),
      );
    const store = createProfileStore();
    store.set(autoElevationsAtom, false);
    store.set(elevationSourcesAtom, []);
    const { result } = renderHook(useHglProfileData, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });

    await waitFor(() => expect(result.current.terrain?.[0].elevation).toBe(20));
    expect(fetchElevations).toHaveBeenCalledTimes(1);
    expect(result.current.points.map((point) => point.elevation)).toEqual([
      20, 20,
    ]);
    const assets = store.get(stagingModelDerivedAtom).assets;
    expect(getNode(assets, IDS.J1)?.elevation).toBe(5);
    expect(getNode(assets, IDS.J2)?.elevation).toBe(15);
    expect(store.get(autoElevationsAtom)).toBe(false);
    expect(store.get(elevationSourcesAtom)).toEqual([]);

    act(() => {
      store.set(autoElevationsAtom, true);
      store.set(elevationSourcesAtom, [
        { ...mapboxElevations.mapboxElevationSource, enabled: false },
      ]);
    });

    expect(fetchElevations).toHaveBeenCalledTimes(1);

    act(() => {
      store.set(projectSettingsAtom, (settings) => ({
        ...settings,
        units: { ...settings.units, elevation: "ft" },
      }));
    });

    await waitFor(() =>
      expect(result.current.terrain?.[0].elevation).toBe(65.62),
    );
    expect(fetchElevations).toHaveBeenCalledTimes(2);
    expect(fetchElevations).toHaveBeenLastCalledWith(expect.any(Array), "ft", {
      offline: false,
      signal: expect.any(AbortSignal),
    });
  });

  it("follows Mapbox terrain peaks between nodes instead of a straight node chord", async () => {
    vi.spyOn(mapboxElevations, "fetchMapboxElevations").mockImplementation(
      (points) =>
        Promise.resolve(
          points.map((_, index) =>
            index === 0 ? 30 : index === points.length - 1 ? 40 : 80,
          ),
        ),
    );
    const store = createProfileStore();
    const { result } = renderHook(useHglProfileData, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });

    await waitFor(() => expect(result.current.terrain).not.toBeNull());
    expect(result.current.elevationData).toBe(result.current.terrainData);
    expect(result.current.elevationData.length).toBeGreaterThan(
      result.current.points.length,
    );
    expect(
      result.current.elevationData.some(([, elevation]) => elevation === 80),
    ).toBe(true);
    expect(result.current.points.map((point) => point.elevation)).toEqual([
      30, 40,
    ]);
    const assets = store.get(stagingModelDerivedAtom).assets;
    expect(getNode(assets, IDS.J1)?.elevation).toBe(5);
    expect(getNode(assets, IDS.J2)?.elevation).toBe(15);
  });

  it("discards a pending response after the path geometry changes", async () => {
    const resolveRequests: (() => void)[] = [];
    const fetchElevations = vi
      .spyOn(mapboxElevations, "fetchMapboxElevations")
      .mockImplementation(
        (points) =>
          new Promise((resolve) => {
            const elevation = points[0].lng === 120 ? 10 : 20;
            resolveRequests.push(() => resolve(points.map(() => elevation)));
          }),
      );
    const store = createProfileStore();
    const { result } = renderHook(useHglProfileData, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });

    expect(fetchElevations).toHaveBeenCalledTimes(1);

    expect(result.current.points.map((point) => point.elevation)).toEqual([
      null,
      null,
    ]);

    act(() => {
      store.set(stagingModelDerivedAtom, buildModel(121));
    });

    expect(fetchElevations).toHaveBeenCalledTimes(2);
    expect(fetchElevations.mock.calls[0][2]?.signal?.aborted).toBe(true);

    await act(async () => {
      resolveRequests[1]();
      await Promise.resolve();
    });

    expect(result.current.terrain?.[0].elevation).toBe(20);
    expect(result.current.terrainSamples[0].coordinates[0]).toBe(121);

    await act(async () => {
      resolveRequests[0]();
      await Promise.resolve();
    });

    expect(result.current.terrain?.[0].elevation).toBe(20);
    expect(fetchElevations).toHaveBeenCalledTimes(2);
  });

  it("refreshes after reconnecting", async () => {
    const fetchElevations = vi
      .spyOn(mapboxElevations, "fetchMapboxElevations")
      .mockImplementation((points, _unit, options) =>
        Promise.resolve(points.map(() => (options?.offline ? null : 20))),
      );
    const store = createProfileStore();
    store.set(offlineAtom, true);
    const { result } = renderHook(useHglProfileData, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });

    await waitFor(() => expect(result.current.terrain).not.toBeNull());
    expect(result.current.terrain?.[0].elevation).toBeNull();
    expect(result.current.points.map((point) => point.elevation)).toEqual([
      null,
      null,
    ]);

    act(() => store.set(offlineAtom, false));

    await waitFor(() => expect(result.current.terrain?.[0].elevation).toBe(20));
    expect(fetchElevations).toHaveBeenCalledTimes(2);
  });

  it("skips Mapbox for an unprojected model", () => {
    const fetchElevations = vi.spyOn(mapboxElevations, "fetchMapboxElevations");
    const store = createProfileStore();
    store.set(hglProfileAtom, (profile) =>
      profile ? { ...profile, isUnprojected: true } : profile,
    );
    const { result } = renderHook(useHglProfileData, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    });

    expect(result.current.terrain).toBeNull();
    expect(fetchElevations).not.toHaveBeenCalled();
  });
});

function buildModel(longitude = 120) {
  return HydraulicModelBuilder.with()
    .aJunction(IDS.J1, { coordinates: [longitude, 6], elevation: 5 })
    .aJunction(IDS.J2, { coordinates: [longitude + 0.001, 6], elevation: 15 })
    .aPipe(IDS.P1, {
      startNodeId: IDS.J1,
      endNodeId: IDS.J2,
      length: 100,
    })
    .build();
}

function createProfileStore() {
  const store = setInitialState({ hydraulicModel: buildModel() });
  store.set(offlineAtom, false);
  store.set(projectSettingsAtom, (settings) => ({
    ...settings,
    units: { ...settings.units, elevation: "m" },
  }));
  store.set(hglProfileAtom, {
    id: "terrain-profile",
    anchors: [IDS.J1, IDS.J2],
    terrain: null,
    isUnprojected: false,
  });
  return store;
}
