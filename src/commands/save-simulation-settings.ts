import { useCallback } from "react";
import { useAtomCallback } from "jotai/utils";
import {
  buildUpdatedProjectSettings,
  buildUpdatedSettings,
  hasChanges,
  type FormValues,
} from "src/dialogs/simulation-settings/simulation-settings-data";
import { useProjectSettingsTransaction } from "src/hooks/persistence/use-project-settings-transaction";
import { useSimulationSettingsTransaction } from "src/hooks/persistence/use-simulation-settings-transaction";
import { rejectChange } from "src/hooks/persistence/use-model-transaction";
import {
  serializeProjectSettings,
  serializeSimulationSettings,
} from "src/lib/db";
import { isSimulationTimingDraftValid } from "src/lib/simulation-timing-draft";
import {
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
} from "src/state/derived-branch-state";
import { projectSettingsAtom } from "src/state/project-settings";
import { hasScenariosAtom } from "src/state/scenarios";
import {
  initialSimulationState,
  simulationStepAtom,
  simulationStepTransitionDurationAtom,
} from "src/state/simulation";
import { simulationPlaybackAtom } from "src/state/simulation-playback";

export const useSaveSimulationSettings = () => {
  const { transact: transactSimulationSettings } =
    useSimulationSettingsTransaction();
  const { transact: transactProjectSettings } = useProjectSettingsTransaction();

  return useAtomCallback(
    useCallback(
      async (get, set, values: FormValues): Promise<boolean> => {
        if (!isSimulationTimingDraftValid(values)) return false;

        const projectSettings = get(projectSettingsAtom);
        const simulationSettings = get(simulationSettingsDerivedAtom);

        try {
          const nextProjectSettings = buildUpdatedProjectSettings(
            values,
            projectSettings,
          );
          const projectSettingsChanged =
            nextProjectSettings !== projectSettings;
          if (projectSettingsChanged && get(hasScenariosAtom)) return false;

          const generalSettingsChanged =
            nextProjectSettings.units.flow !== projectSettings.units.flow ||
            nextProjectSettings.units.pressure !==
              projectSettings.units.pressure ||
            nextProjectSettings.headlossFormula !==
              projectSettings.headlossFormula;
          const simulationSettingsChanged =
            generalSettingsChanged || hasChanges(values, simulationSettings);
          const nextSimulationSettings = simulationSettingsChanged
            ? buildUpdatedSettings(values, simulationSettings)
            : simulationSettings;

          if (projectSettingsChanged) {
            serializeProjectSettings(nextProjectSettings);
          }
          if (simulationSettingsChanged) {
            serializeSimulationSettings(nextSimulationSettings);
          }

          if (
            simulationSettingsChanged &&
            !transactSimulationSettings(nextSimulationSettings)
          ) {
            return false;
          }

          if (generalSettingsChanged) {
            const previousSimulation = get(simulationDerivedAtom);
            set(simulationDerivedAtom, initialSimulationState);
            set(simulationStepAtom, null);
            set(simulationStepTransitionDurationAtom, 0);
            set(simulationPlaybackAtom, {
              ...get(simulationPlaybackAtom),
              playingAtSpeedMs: 0,
            });
            if ("epsResultsReader" in previousSimulation) {
              void previousSimulation.epsResultsReader
                ?.dispose()
                .catch(() => {});
            }
          }

          if (projectSettingsChanged) {
            return await transactProjectSettings(nextProjectSettings);
          }
          return true;
        } catch (error) {
          return rejectChange(set, error);
        }
      },
      [transactProjectSettings, transactSimulationSettings],
    ),
  );
};
