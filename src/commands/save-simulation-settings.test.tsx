import { act, renderHook } from "@testing-library/react";
import { Provider } from "jotai";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  defaultProjectSettings,
  type ProjectSettings,
} from "@epanet-js/project-settings";
import type { Junction, Pipe } from "@epanet-js/hydraulic-model";
import { setInitialState } from "src/__helpers__/state";
import {
  buildInitialValues,
  type FormValues,
} from "src/dialogs/simulation-settings/simulation-settings-data";
import { useInProcessDb } from "src/lib/db/__test-helpers__/in-process-db";
import { importProject } from "src/lib/db/commands/import-project";
import { fetchProject } from "src/lib/db/commands/fetch-project";
import { writeQueue } from "src/lib/persistence/write-queue";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import type { EPSResultsReader } from "src/simulation";
import {
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { dialogAtom } from "src/state/dialog";
import { projectSettingsAtom } from "src/state/project-settings";
import {
  hasUnsavedChangesRevisionAtom,
  projectDataVersionAtom,
} from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import { simulationStepAtom } from "src/state/simulation";
import type { Store } from "src/state";
import { useSaveSimulationSettings } from "./save-simulation-settings";

const IDS = { J1: 1, J2: 2, P1: 3 } as const;

describe("save simulation settings", () => {
  useInProcessDb();

  it("persists general settings together with simulation edits", async () => {
    const store = await aSavedProject();
    const model = store.get(stagingModelDerivedAtom);
    const settings = store.get(simulationSettingsDerivedAtom);
    const projectSettings = store.get(projectSettingsAtom);
    const { result } = renderSaveCommand(store);

    await act(async () => {
      expect(
        await result.current({
          ...buildInitialValues(settings, projectSettings),
          flowUnits: "GPM",
          pressureUnits: "kPa",
          headlossFormula: "D-W",
          globalDemandMultiplier: 2,
          qualityMassUnit: "ug/L",
        }),
      ).toBe(true);
      await writeQueue.whenIdle();
    });

    const persisted = await fetchProject();
    expect(persisted.projectSettings).toMatchObject({
      name: projectSettings.name,
      uniqueId: projectSettings.uniqueId,
      projection: projectSettings.projection,
      formatting: projectSettings.formatting,
      headlossFormula: "D-W",
      units: {
        flow: "gal/min",
        length: "ft",
        diameter: "in",
        pressure: "kPa",
        chemicalConcentration: "ug/L",
      },
      defaults: { pipe: { diameter: 250, roughness: 0.1 } },
    });
    expect(persisted.simulationSettings).toMatchObject({
      globalDemandMultiplier: 2,
      qualityMassUnit: "ug/L",
    });
    expect(persisted.simulationSettings.version).not.toBe(settings.version);
    expect(
      buildInitialValues(
        persisted.simulationSettings,
        persisted.projectSettings,
      ),
    ).toMatchObject({
      flowUnits: "GPM",
      pressureUnits: "kPa",
      headlossFormula: "D-W",
    });
    expect(store.get(stagingModelDerivedAtom)).toBe(model);
    expect(
      (persisted.hydraulicModel.assets.get(IDS.J1) as Junction).elevation,
    ).toBe(50);
    expect((persisted.hydraulicModel.assets.get(IDS.P1) as Pipe).length).toBe(
      100,
    );
    expect(
      (persisted.hydraulicModel.assets.get(IDS.P1) as Pipe).roughness,
    ).toBe(120);
    expect(persisted.hydraulicModel.demands.junctions.get(IDS.J1)).toEqual([
      { baseDemand: 5 },
    ]);
    expect(store.get(hasUnsavedChangesRevisionAtom)).toBe(true);
  });

  it.each([
    { flowUnits: "CMH" },
    { pressureUnits: "psi" },
    { headlossFormula: "C-M" },
  ] satisfies Partial<FormValues>[])(
    "invalidates results after changing %j alone",
    async (edit) => {
      const store = await aSavedProject();
      const settings = store.get(simulationSettingsDerivedAtom);
      const { result } = renderSaveCommand(store);

      await act(async () => {
        expect(
          await result.current({
            ...buildInitialValues(settings, store.get(projectSettingsAtom)),
            ...edit,
          }),
        ).toBe(true);
      });

      expect(store.get(simulationSettingsDerivedAtom).version).not.toBe(
        settings.version,
      );
      expect(store.get(simulationDerivedAtom)).toEqual({ status: "idle" });
      expect(store.get(simulationStepAtom)).toBeNull();
    },
  );

  it("keeps unchanged settings and results intact", async () => {
    const store = await aSavedProject();
    const settings = store.get(simulationSettingsDerivedAtom);
    const projectSettings = store.get(projectSettingsAtom);
    const simulation = store.get(simulationDerivedAtom);
    const projectVersion = store.get(projectDataVersionAtom);
    const { result } = renderSaveCommand(store);

    await act(async () => {
      expect(
        await result.current(buildInitialValues(settings, projectSettings)),
      ).toBe(true);
    });

    expect(store.get(simulationSettingsDerivedAtom)).toBe(settings);
    expect(store.get(projectSettingsAtom)).toBe(projectSettings);
    expect(store.get(simulationDerivedAtom)).toBe(simulation);
    expect(store.get(simulationStepAtom)).toBe(3);
    expect(store.get(projectDataVersionAtom)).toBe(projectVersion);
    expect(store.get(hasUnsavedChangesRevisionAtom)).toBe(false);
  });

  it("clears results before disposing the previous reader", async () => {
    const store = await aSavedProject();
    const settings = store.get(simulationSettingsDerivedAtom);
    const cleanupSnapshots: unknown[] = [];
    const dispose = vi.fn(() => {
      cleanupSnapshots.push({
        simulation: store.get(simulationDerivedAtom),
        step: store.get(simulationStepAtom),
      });
      return Promise.resolve();
    });
    store.set(simulationDerivedAtom, {
      status: "success",
      report: "Previous run",
      modelVersion: store.get(stagingModelDerivedAtom).version,
      settingsVersion: settings.version,
      epsResultsReader: { dispose } as unknown as EPSResultsReader,
    });
    const { result } = renderSaveCommand(store);

    await act(async () => {
      expect(
        await result.current({
          ...buildInitialValues(settings, store.get(projectSettingsAtom)),
          pressureUnits: "psi",
        }),
      ).toBe(true);
    });

    expect(dispose).toHaveBeenCalledOnce();
    expect(cleanupSnapshots).toEqual([
      { simulation: { status: "idle" }, step: null },
    ]);
  });

  it.each([
    { pressureUnits: "invalid", globalDemandMultiplier: 2 },
    { pressureUnits: "psi", globalDemandMultiplier: NaN },
  ])(
    "rejects invalid edits before either settings update: %j",
    async (edit) => {
      const store = await aSavedProject();
      const settings = store.get(simulationSettingsDerivedAtom);
      const projectSettings = store.get(projectSettingsAtom);
      const simulation = store.get(simulationDerivedAtom);
      const projectVersion = store.get(projectDataVersionAtom);
      const { result } = renderSaveCommand(store);

      await act(async () => {
        expect(
          await result.current({
            ...buildInitialValues(settings, projectSettings),
            ...edit,
          } as FormValues),
        ).toBe(false);
        await writeQueue.whenIdle();
      });

      expect(store.get(dialogAtom)).toEqual({ type: "changeNotApplied" });
      expect(store.get(simulationSettingsDerivedAtom)).toBe(settings);
      expect(store.get(projectSettingsAtom)).toBe(projectSettings);
      expect(store.get(projectDataVersionAtom)).toBe(projectVersion);
      expect(store.get(simulationDerivedAtom)).toBe(simulation);
      expect(store.get(simulationStepAtom)).toBe(3);
      const persisted = await fetchProject();
      expect(persisted.simulationSettings).toEqual(settings);
      expect(persisted.projectSettings).toEqual(projectSettings);
    },
  );

  it("blocks project-wide changes while scenarios exist", async () => {
    const store = await aSavedProject();
    const worktree = store.get(worktreeAtom);
    store.set(worktreeAtom, { ...worktree, scenarios: ["scenario-1"] });
    const settings = store.get(simulationSettingsDerivedAtom);
    const projectSettings = store.get(projectSettingsAtom);
    const { result } = renderSaveCommand(store);

    await act(async () => {
      expect(
        await result.current({
          ...buildInitialValues(settings, projectSettings),
          pressureUnits: "psi",
          globalDemandMultiplier: 2,
        }),
      ).toBe(false);
    });

    expect(store.get(simulationSettingsDerivedAtom)).toBe(settings);
    expect(store.get(projectSettingsAtom)).toBe(projectSettings);
    expect(store.get(simulationStepAtom)).toBe(3);
  });
});

const renderSaveCommand = (store: Store) =>
  renderHook(() => useSaveSimulationSettings(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  });

const aSavedProject = async (): Promise<Store> => {
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(IDS.J1, { elevation: 50 })
    .aJunction(IDS.J2, { elevation: 40 })
    .aPipe(IDS.P1, {
      startNodeId: IDS.J1,
      endNodeId: IDS.J2,
      length: 100,
      diameter: 200,
      roughness: 120,
    })
    .aJunctionDemand(IDS.J1, [{ baseDemand: 5 }])
    .build();
  const projectSettings: ProjectSettings = {
    ...defaultProjectSettings,
    name: "Existing network",
    uniqueId: "saved-project",
    defaults: {
      ...defaultProjectSettings.defaults,
      pipe: { diameter: 250, roughness: 140 },
    },
    formatting: { decimals: { pressure: 2 }, defaultDecimals: 4 },
  };
  const store = setInitialState({
    hydraulicModel,
    simulationSettings: defaultSimulationSettings,
    simulation: {
      status: "success",
      report: "Previous run",
      modelVersion: hydraulicModel.version,
      settingsVersion: defaultSimulationSettings.version,
    },
    simulationStep: 3,
  });
  store.set(projectSettingsAtom, projectSettings);
  await importProject({
    newDb: true,
    hydraulicModel,
    projectSettings,
    simulationSettings: defaultSimulationSettings,
  });
  return store;
};
