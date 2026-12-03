import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";
import { EPSResultsReader } from "src/simulation";
import type { EPSSimulationResult } from "src/simulation/epanet/worker";
import type { SimulationSettings } from "src/simulation/simulation-settings";
import { OPFSStorage, type IKeyBufferStore } from "src/infra/storage";
import { getSimulationMetadata } from "src/simulation/epanet/simulation-metadata";
import { simulationStartDateTimeAtom } from "src/state/simulation-timeline";
import { branchStateAtom, isBranchLoaded } from "src/state/branch-state";
import { worktreeAtom } from "src/state/scenarios";
import { clearQuickGraphPropertyAtom } from "src/state/quick-graph";
import type {
  SimulationRunLocation,
  SimulationState,
} from "src/state/simulation";
import { commitBranchSimulationResultAtom } from "src/state/simulation-step";

export type SimulationRunToRecord = {
  status: EPSSimulationResult["status"];
  report: string;
  metadata: ArrayBuffer;
  location: SimulationRunLocation;
  modelVersion: string;
  simulationSettings: SimulationSettings;
  previousReader: EPSResultsReader | undefined;
  previousSourceId: string;
  resultsStorage?: IKeyBufferStore;
  startTimestamp?: number;
  previousSimulation?: SimulationState;
  expectedSimulation?: SimulationState;
  shouldRecord?: () => boolean;
};

export const useRecordSimulationRun = () => {
  return useAtomCallback(
    useCallback(
      async (
        get,
        set,
        {
          status,
          report,
          metadata,
          location,
          modelVersion,
          simulationSettings,
          previousReader,
          previousSourceId,
          resultsStorage,
          startTimestamp = get(simulationStartDateTimeAtom),
          previousSimulation,
          expectedSimulation,
          shouldRecord,
        }: SimulationRunToRecord,
      ): Promise<EPSResultsReader | undefined | null> => {
        const { appId, scenarioKey, runId } = location;
        let epsReader: EPSResultsReader | undefined = undefined;
        const storage =
          resultsStorage ?? new OPFSStorage(appId, scenarioKey, runId);
        const restorePendingSimulation = () => {
          if (!previousSimulation || !expectedSimulation) return;
          const states = get(branchStateAtom);
          const branch = states.get(scenarioKey);
          if (branch?.simulation !== expectedSimulation) return;
          set(
            branchStateAtom,
            new Map(states).set(scenarioKey, {
              ...branch,
              simulation: previousSimulation,
              simulationSourceId: previousSourceId,
            }),
          );
        };

        if (status === "success" || status === "warning") {
          epsReader = new EPSResultsReader(storage);
          try {
            await epsReader.initialize(metadata);
          } catch (error) {
            restorePendingSimulation();
            await epsReader.dispose();
            throw error;
          }
        } else {
          await storage.clearRun().catch(() => {});
        }

        const branch = get(branchStateAtom).get(scenarioKey);
        let canRecord: boolean;
        try {
          canRecord =
            !!branch &&
            isBranchLoaded(branch) &&
            branch.hydraulicModel.version === modelVersion &&
            branch.simulationSettings.version === simulationSettings.version &&
            (!expectedSimulation || branch.simulation === expectedSimulation) &&
            (!shouldRecord || shouldRecord());
        } catch (error) {
          restorePendingSimulation();
          await storage.clearRun().catch(() => {});
          throw error;
        }
        if (!canRecord) {
          restorePendingSimulation();
          if (epsReader) await epsReader.dispose();
          else await storage.clearRun().catch(() => {});
          return null;
        }

        if (
          get(worktreeAtom).activeBranchId === scenarioKey &&
          (status === "success" || status === "warning")
        ) {
          if (simulationSettings.qualitySimulationType !== "age") {
            set(clearQuickGraphPropertyAtom, "waterAge");
          }
          if (simulationSettings.qualitySimulationType !== "trace") {
            set(clearQuickGraphPropertyAtom, "waterTrace");
          }
          if (simulationSettings.qualitySimulationType !== "chemical") {
            set(clearQuickGraphPropertyAtom, "chemicalConcentration");
          }
        }

        set(commitBranchSimulationResultAtom, scenarioKey, {
          status,
          report,
          modelVersion,
          settingsVersion: simulationSettings.version,
          startTimestamp,
          reportingStartTime: epsReader
            ? getSimulationMetadata(metadata).reportingStartTime
            : undefined,
          epsResultsReader: epsReader,
          runLocation:
            epsReader && !resultsStorage
              ? { appId, scenarioKey, runId }
              : undefined,
        });

        if (
          previousReader &&
          previousReader !== epsReader &&
          previousSourceId === scenarioKey
        ) {
          const branchStates = get(branchStateAtom);
          const stillDependedOn = Array.from(branchStates.entries()).some(
            ([id, state]) =>
              id !== scenarioKey && state.simulationSourceId === scenarioKey,
          );
          if (!stillDependedOn) {
            void previousReader.dispose().catch(() => {});
          }
        }

        return epsReader;
      },
      [],
    ),
  );
};
