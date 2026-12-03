import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { Provider } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { setInitialState } from "src/__helpers__/state";
import {
  InMemoryStorage,
  OPFSStorage,
  type IKeyBufferStore,
} from "src/infra/storage";
import type { EPSResultsReader } from "src/simulation";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { branchStateAtom, type BranchState } from "src/state/branch-state";
import { worktreeAtom } from "src/state/scenarios";
import {
  simulationStepAtom,
  simulationStepTransitionDurationAtom,
  type SimulationState,
} from "src/state/simulation";
import { simulationStartDateTimeAtom } from "src/state/simulation-timeline";
import {
  defaultQuickGraphProperty,
  quickGraphPropertyAtom,
} from "src/state/quick-graph";
import {
  useRecordSimulationRun,
  type SimulationRunToRecord,
} from "./use-record-simulation-run";

const initializeReader = vi.hoisted(() => vi.fn<() => Promise<void>>());

vi.mock("src/simulation", () => ({
  EPSResultsReader: class {
    constructor(private storage: IKeyBufferStore) {}
    initialize = initializeReader;
    dispose = vi.fn(() => this.storage.clearRun());
  },
}));

vi.mock("src/simulation/epanet/simulation-metadata", () => ({
  getSimulationMetadata: () => ({ reportingStartTime: 3600 }),
}));

const START_TIMESTAMP = 1_800_000_000_000;

describe("record simulation run", () => {
  beforeEach(() => {
    initializeReader.mockReset().mockResolvedValue(undefined);
  });

  it("records the captured branch without changing another branch's timeline or graph", async () => {
    const fixture = await aPendingRun();
    const deferred = deferInitialization();
    const { store, input, record, previousReader } = fixture;
    const main = store.get(branchStateAtom).get("main") as BranchState;
    const scenarioSimulation: SimulationState = { status: "idle" };
    store.set(
      branchStateAtom,
      new Map(store.get(branchStateAtom)).set("scenario", {
        ...main,
        hydraulicModel: HydraulicModelBuilder.empty(),
        simulation: scenarioSimulation,
        simulationSourceId: "scenario",
      }),
    );
    let pending!: ReturnType<typeof record>;
    act(() => {
      pending = record(input);
    });
    act(() => {
      store.set(worktreeAtom, {
        ...store.get(worktreeAtom),
        activeBranchId: "scenario",
      });
    });

    await act(async () => {
      deferred.resolve();
      expect(await pending).not.toBeNull();
    });

    const states = store.get(branchStateAtom);
    expect(states.get("main")?.simulation).toMatchObject({
      status: "success",
      startTimestamp: START_TIMESTAMP,
      reportingStartTime: 3600,
    });
    expect(states.get("main")?.simulationSourceId).toBe("main");
    expect(states.get("scenario")?.simulation).toBe(scenarioSimulation);
    expect(states.get("scenario")?.simulationSourceId).toBe("scenario");
    expect(store.get(simulationStepAtom)).toBe(4);
    expect(store.get(simulationStepTransitionDurationAtom)).toBe(400);
    expect(store.get(quickGraphPropertyAtom).pipe).toBe("waterAge");
    expect(fixture.storage.getCount()).toBe(1);
    expect(previousReader.dispose).toHaveBeenCalledOnce();
  });

  it("publishes an active branch's reader before resetting its timeline", async () => {
    const { store, input, record, storage } = await aPendingRun();
    const observed: SimulationState[] = [];
    const unsubscribe = store.sub(simulationStepAtom, () => {
      observed.push(store.get(branchStateAtom).get("main")!.simulation!);
    });
    let reader: EPSResultsReader | undefined | null;

    await act(async () => {
      reader = await record(input);
    });

    const simulation = store.get(branchStateAtom).get("main")?.simulation;
    expect(observed).toEqual([simulation]);
    expect(simulation).toMatchObject({
      status: "success",
      epsResultsReader: reader,
    });
    expect(
      simulation && "runLocation" in simulation
        ? simulation.runLocation
        : undefined,
    ).toBeUndefined();
    expect(store.get(simulationStepAtom)).toBe(0);
    expect(store.get(simulationStepTransitionDurationAtom)).toBe(0);
    expect(store.get(quickGraphPropertyAtom).pipe).toBe("flow");
    expect(storage.getCount()).toBe(1);
    unsubscribe();
  });

  it.each(["model", "settings"] as const)(
    "discards results after the captured %s changes and restores the pending simulation",
    async (changed) => {
      const {
        store,
        input,
        record,
        previousSimulation,
        storage,
        previousReader,
      } = await aPendingRun();
      const deferred = deferInitialization();
      let pending!: ReturnType<typeof record>;
      act(() => {
        pending = record(input);
      });
      act(() => {
        const states = store.get(branchStateAtom);
        const branch = states.get("main") as BranchState;
        store.set(
          branchStateAtom,
          new Map(states).set("main", {
            ...branch,
            ...(changed === "model"
              ? { hydraulicModel: HydraulicModelBuilder.empty() }
              : {
                  simulationSettings: {
                    ...branch.simulationSettings,
                    version: "changed",
                  },
                }),
          }),
        );
      });

      await act(async () => {
        deferred.resolve();
        expect(await pending).toBeNull();
      });

      expect(store.get(branchStateAtom).get("main")?.simulation).toBe(
        previousSimulation,
      );
      expect(storage.getCount()).toBe(0);
      expect(previousReader.dispose).not.toHaveBeenCalled();
      expect(store.get(simulationStepAtom)).toBe(4);
    },
  );

  it("does not restore over a newer run while discarding an older result", async () => {
    const { store, input, record, storage } = await aPendingRun();
    const deferred = deferInitialization();
    const newerSimulation: SimulationState = { status: "running" };
    let pending!: ReturnType<typeof record>;
    act(() => {
      pending = record(input);
      const states = store.get(branchStateAtom);
      const branch = states.get("main") as BranchState;
      store.set(
        branchStateAtom,
        new Map(states).set("main", {
          ...branch,
          simulation: newerSimulation,
        }),
      );
    });

    await act(async () => {
      deferred.resolve();
      expect(await pending).toBeNull();
    });

    expect(store.get(branchStateAtom).get("main")?.simulation).toBe(
      newerSimulation,
    );
    expect(storage.getCount()).toBe(0);
  });

  it("discards an initialized reader when its original branch was removed", async () => {
    const { store, input, record, storage } = await aPendingRun();
    const deferred = deferInitialization();
    let pending!: ReturnType<typeof record>;
    act(() => {
      pending = record(input);
      store.set(branchStateAtom, new Map());
    });

    await act(async () => {
      deferred.resolve();
      expect(await pending).toBeNull();
    });

    expect(store.get(branchStateAtom).has("main")).toBe(false);
    expect(storage.getCount()).toBe(0);
  });

  it("retains the previous reader while another branch inherits its results", async () => {
    const { store, input, record, previousSimulation, previousReader } =
      await aPendingRun();
    const main = store.get(branchStateAtom).get("main") as BranchState;
    store.set(
      branchStateAtom,
      new Map(store.get(branchStateAtom)).set("scenario", {
        ...main,
        simulation: previousSimulation,
        simulationSourceId: "main",
      }),
    );

    await act(async () => {
      expect(await record(input)).not.toBeNull();
    });

    expect(previousReader.dispose).not.toHaveBeenCalled();
    expect(store.get(branchStateAtom).get("scenario")?.simulation).toBe(
      previousSimulation,
    );
  });

  it("rechecks promotion eligibility after reader initialization", async () => {
    const { store, input, record, previousSimulation, storage } =
      await aPendingRun();
    const deferred = deferInitialization();
    const shouldRecord = vi.fn(
      () => store.get(simulationStartDateTimeAtom) === START_TIMESTAMP,
    );
    let pending!: ReturnType<typeof record>;
    act(() => {
      pending = record({ ...input, shouldRecord });
      store.set(simulationStartDateTimeAtom, START_TIMESTAMP + 1000);
    });
    expect(shouldRecord).not.toHaveBeenCalled();

    await act(async () => {
      deferred.resolve();
      expect(await pending).toBeNull();
    });

    expect(shouldRecord).toHaveBeenCalledOnce();
    expect(store.get(branchStateAtom).get("main")?.simulation).toBe(
      previousSimulation,
    );
    expect(storage.getCount()).toBe(0);
  });

  it("records a failed run without retaining temporary result files", async () => {
    const { store, input, record, storage } = await aPendingRun();

    await act(async () => {
      expect(await record({ ...input, status: "failure" })).toBeUndefined();
    });

    expect(store.get(branchStateAtom).get("main")?.simulation?.status).toBe(
      "failure",
    );
    expect(storage.getCount()).toBe(0);
    expect(initializeReader).not.toHaveBeenCalled();
  });

  it("cleans failed OPFS initialization and restores the previous simulation", async () => {
    const { store, input, record, previousSimulation } = await aPendingRun();
    const clearRun = vi
      .spyOn(OPFSStorage.prototype, "clearRun")
      .mockResolvedValue(undefined);
    initializeReader.mockRejectedValueOnce(new Error("Unreadable results"));

    try {
      await act(async () => {
        await expect(
          record({ ...input, resultsStorage: undefined }),
        ).rejects.toThrow("Unreadable results");
      });

      expect(clearRun).toHaveBeenCalledOnce();
      expect(store.get(branchStateAtom).get("main")?.simulation).toBe(
        previousSimulation,
      );
      expect(store.get(simulationStepAtom)).toBe(4);
    } finally {
      clearRun.mockRestore();
    }
  });
});

async function aPendingRun() {
  const previousReader = {
    dispose: vi.fn().mockResolvedValue(undefined),
  } as unknown as EPSResultsReader;
  const model = HydraulicModelBuilder.empty();
  const simulationSettings = {
    ...defaultSimulationSettings,
    version: "settings",
  };
  const previousSimulation: SimulationState = {
    status: "success",
    report: "Previous",
    modelVersion: model.version,
    settingsVersion: simulationSettings.version,
    epsResultsReader: previousReader,
  };
  const store = setInitialState({
    hydraulicModel: model,
    simulationSettings,
    simulation: previousSimulation,
  });
  const expectedSimulation: SimulationState = {
    ...previousSimulation,
    status: "running",
  };
  const main = store.get(branchStateAtom).get("main") as BranchState;
  store.set(
    branchStateAtom,
    new Map([["main", { ...main, simulation: expectedSimulation }]]),
  );
  store.set(simulationStartDateTimeAtom, START_TIMESTAMP);
  store.set(simulationStepAtom, 4);
  store.set(simulationStepTransitionDurationAtom, 400);
  store.set(quickGraphPropertyAtom, {
    ...defaultQuickGraphProperty,
    pipe: "waterAge",
  });
  const storage = new InMemoryStorage("run", { shared: false });
  await storage.save("results.out", new ArrayBuffer(4));
  const { result } = renderHook(useRecordSimulationRun, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    ),
  });
  const input: SimulationRunToRecord = {
    status: "success",
    report: "Complete",
    metadata: new ArrayBuffer(0),
    location: { appId: "app", scenarioKey: "main", runId: "run" },
    modelVersion: model.version,
    simulationSettings,
    previousReader,
    previousSourceId: "main",
    startTimestamp: START_TIMESTAMP,
    resultsStorage: storage,
    previousSimulation,
    expectedSimulation,
  };
  return {
    store,
    input,
    record: result.current,
    storage,
    previousSimulation,
    previousReader,
  };
}

function deferInitialization() {
  let resolve!: () => void;
  initializeReader.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  return { resolve: () => resolve() };
}
