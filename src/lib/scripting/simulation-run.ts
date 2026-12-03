import type { SimulationInp } from "@epanet-js/simulation";
import {
  InMemoryStorage,
  OPFSStorage,
  isOPFSAvailable,
  type IKeyBufferStore,
} from "src/infra/storage";
import { getAppId } from "src/infra/app-instance";
import { nanoid } from "src/lib/id";
import { runSimulation } from "src/simulation";
import type { ScriptResultsLocation, ScriptSimulationRun } from "./registry";

export type ScriptSimulationRecord = {
  status: ScriptSimulationRun["status"];
  report: string;
  metadata: ArrayBuffer;
  location: ScriptResultsLocation;
  resultsStorage?: IKeyBufferStore;
  startTimestamp: number;
};

type PromotionState = {
  modelVersion: string;
  settingsVersion: string;
  startTimestamp: number;
  scenarioKey: string;
  isSimulationRunning: boolean;
};

type ScriptState = {
  areEditsInModel: boolean;
  hasEdits: boolean;
  modelVersion: string;
  settingsVersion: string;
};

export const canKeepScriptSimulation = (
  run: Pick<ScriptSimulationRecord, "location" | "startTimestamp">,
  script: ScriptState,
  current: PromotionState,
): boolean =>
  script.areEditsInModel &&
  (script.hasEdits || current.modelVersion === script.modelVersion) &&
  current.settingsVersion === script.settingsVersion &&
  current.startTimestamp === run.startTimestamp &&
  current.scenarioKey === run.location.scenarioKey &&
  !current.isSimulationRunning;

export const createScriptSimulationRunner =
  ({
    runQuality,
    startTimestamp,
    runs,
    isFinished,
    isSimulationRunning,
    setSimulating,
    scenarioKey,
  }: {
    runQuality: boolean;
    startTimestamp: number;
    runs: Map<string, ScriptSimulationRecord>;
    isFinished: () => boolean;
    isSimulationRunning: () => boolean;
    setSimulating: (isSimulating: boolean) => void;
    scenarioKey: () => string;
  }) =>
  async (inp: SimulationInp): Promise<ScriptSimulationRun> => {
    if (isFinished()) throw new Error("The script run has finished");
    if (isSimulationRunning())
      throw new Error("A simulation is already running");
    setSimulating(true);
    let location: ScriptResultsLocation | undefined;
    let resultsStorage: IKeyBufferStore | undefined;
    try {
      location = {
        appId: getAppId(),
        scenarioKey: scenarioKey(),
        runId: nanoid(),
      };
      resultsStorage = (await isOPFSAvailable())
        ? undefined
        : new InMemoryStorage(location.runId, { shared: false });
      const { status, report, metadata } = await runSimulation(
        inp,
        location.appId,
        undefined,
        { runQuality },
        location.scenarioKey,
        location.runId,
        resultsStorage,
      );
      const run = {
        status,
        report,
        metadata,
        location,
        resultsStorage,
        startTimestamp,
      };
      const hasResults = status === "success" || status === "warning";
      if (isFinished() || !hasResults) await clearScriptRun(run);
      if (!isFinished()) runs.set(location.runId, run);
      return {
        runId: location.runId,
        status,
        report,
        location:
          hasResults && !resultsStorage && !isFinished() ? location : null,
      };
    } catch (error) {
      if (location) await clearScriptRun({ location, resultsStorage });
      throw error;
    } finally {
      setSimulating(false);
    }
  };

export const clearScriptRun = async (
  run: Pick<ScriptSimulationRecord, "location" | "resultsStorage">,
) => {
  const { appId, scenarioKey, runId } = run.location;
  await (run.resultsStorage ?? new OPFSStorage(appId, scenarioKey, runId))
    .clearRun()
    .catch(() => {});
};
