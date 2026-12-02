import type { ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setInitialState } from "src/__helpers__/state";
import { useTogglePlayback } from "src/commands/toggle-playback";
import type { EPSResultsReader } from "src/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { dialogAtom, type DialogState } from "src/state/dialog";
import { simulationStepAtom } from "src/state/simulation";
import { simulationPlaybackAtom } from "src/state/simulation-playback";
import { SimulationPlaybackController } from "./simulation-playback-controller";

describe("simulation playback controller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it.each<DialogState>([
    { type: "customGraph" },
    { type: "loggerPressureChart", loggerId: "logger-1" },
  ])(
    "keeps one playback cadence while opening and closing $type",
    async (dialog) => {
      const store = createSimulationStore();
      const steps: (number | null)[] = [];
      const unsubscribe = store.sub(simulationStepAtom, () => {
        steps.push(store.get(simulationStepAtom));
      });
      const { result } = renderPlayback(store);

      act(() => result.current.togglePlayback("buttons"));
      await advancePlayback(250);
      act(() => store.set(dialogAtom, dialog));
      await advancePlayback(750);

      expect(store.get(simulationStepAtom)).toBe(1);
      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(1000);

      await advancePlayback(250);
      act(() => store.set(dialogAtom, null));
      await advancePlayback(750);
      expect(store.get(simulationStepAtom)).toBe(2);

      act(() => store.set(dialogAtom, dialog));
      await advancePlayback(1000);
      expect(steps).toEqual([1, 2, 3]);

      act(() => result.current.togglePlayback("buttons"));
      await advancePlayback(2000);
      expect(store.get(simulationStepAtom)).toBe(3);
      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);

      act(() => result.current.togglePlayback("buttons"));
      await advancePlayback(1000);
      expect(steps).toEqual([1, 2, 3, 4]);
      unsubscribe();
    },
  );

  it.each(["simulationSettings", "simulationReport"] as const)(
    "stops playback when %s replaces the custom graph",
    async (type) => {
      const store = createSimulationStore();
      store.set(dialogAtom, { type: "customGraph" });
      const { result } = renderPlayback(store);

      act(() => result.current.togglePlayback("buttons"));
      await advancePlayback(1000);
      act(() => store.set(dialogAtom, { type }));

      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);
      await advancePlayback(2000);
      expect(store.get(simulationStepAtom)).toBe(1);

      act(() => store.set(dialogAtom, null));
      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);
    },
  );

  it.each(["running", "idle"] as const)(
    "stops playback when the simulation becomes %s with the graph open",
    async (status) => {
      const store = createSimulationStore();
      store.set(dialogAtom, { type: "customGraph" });
      const { result } = renderPlayback(store);

      act(() => result.current.togglePlayback("buttons"));
      await advancePlayback(1000);
      act(() =>
        store.set(
          simulationDerivedAtom,
          status === "running" ? { status: "running" } : { status: "idle" },
        ),
      );

      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);
      await advancePlayback(2000);
      expect(store.get(simulationStepAtom)).toBe(1);
    },
  );

  it("stops at the final timestep while the graph stays open", async () => {
    const store = createSimulationStore(3);
    store.set(dialogAtom, { type: "customGraph" });
    const { result } = renderPlayback(store);

    act(() => result.current.togglePlayback("buttons"));
    await advancePlayback(3000);

    expect(store.get(simulationStepAtom)).toBe(2);
    expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);
    expect(store.get(dialogAtom)).toEqual({ type: "customGraph" });
  });
});

const createSimulationStore = (timestepCount = 8) =>
  setInitialState({
    simulationStep: 0,
    simulation: {
      status: "success",
      report: "",
      modelVersion: "1",
      settingsVersion: "1",
      epsResultsReader: {
        timestepCount,
        getResultsForTimestep: () => Promise.resolve(null),
      } as unknown as EPSResultsReader,
    },
  });

const renderPlayback = (store: ReturnType<typeof createSimulationStore>) =>
  renderHook(useTogglePlayback, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <Provider store={store}>
        <SimulationPlaybackController />
        {children}
      </Provider>
    ),
  });

const advancePlayback = async (milliseconds: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
};
