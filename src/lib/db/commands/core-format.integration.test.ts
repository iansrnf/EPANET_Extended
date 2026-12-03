import { describe, expect, it } from "vitest";
import { ChangeSet } from "@epanet-js/change-set";
import {
  buildLevelOpening,
  createDefaultPumpDefinition,
  type Pipe,
  type Pump,
} from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  applyChangeSet,
  changeAssetControl,
  changeProperties,
} from "@epanet-js/hydraulic-model-operations";
import { withTransaction } from "@epanet-js/ejsdb/worker-api";
import {
  defaultProjectSettings,
  type ProjectSettings,
} from "@epanet-js/project-settings";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { useInProcessDb } from "../__test-helpers__/in-process-db";
import { applyChangeSetToDb } from "./apply-change-set";
import { exportDb } from "./export-db";
import { fetchProject } from "./fetch-project";
import { importProject } from "./import-project";
import { openProject } from "./open-project";

const IDS = { J1: 1, J2: 2, P1: 3, PU1: 4, T1: 5, V1: 6 } as const;

describe("core project format", () => {
  useInProcessDb();

  it("migrates version 30 while preserving loggers and pump definitions", async () => {
    const model = aModel();
    const definition = createDefaultPumpDefinition("1", "Booster");
    model.pumpDefinitions = [definition];
    const projectSettings: ProjectSettings = {
      ...defaultProjectSettings,
      loggers: [
        {
          id: "1",
          label: "Pressure",
          coordinates: [0, 0],
          connection: { assetId: IDS.J1, snapPoint: [0, 0] },
        },
      ],
    };
    await importProject({
      newDb: true,
      hydraulicModel: model,
      projectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("previous-core-format", (db) => {
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("PRAGMA user_version = 30");
    });

    const blob = await exportDb();
    expect(
      await openProject(new File([blob], "version-30.epnt")),
    ).toMatchObject({
      status: "migrated",
      fileVersion: 30,
      appVersion: 32,
    });
    const reopened = await fetchProject();
    expect(reopened.projectSettings.loggers).toEqual(projectSettings.loggers);
    expect(reopened.hydraulicModel.pumpDefinitions).toEqual([definition]);
    expect(
      (reopened.hydraulicModel.assets.get(IDS.PU1) as Pump).pumpDefinitionId,
    ).toBe(definition.id);
    const pipe = reopened.hydraulicModel.assets.get(IDS.P1) as Pipe;
    expect(pipe.leakArea).toBeUndefined();
    expect(pipe.leakExpansion).toBeUndefined();
    expect(pipe.connections).toEqual([IDS.J1, IDS.J2]);
  });

  it("persists leakage edits and restores their previous values on undo", async () => {
    const model = aModel();
    await importProject({
      newDb: true,
      hydraulicModel: model,
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    const change = changeProperties(model, {
      assetIds: [IDS.P1],
      changes: [
        { property: "leakArea", value: 2.5 },
        { property: "leakExpansion", value: 0.04 },
      ],
    });
    await applyChangeSetToDb(change, "forward");
    const blob = await exportDb();
    expect((await openProject(new File([blob], "leakage.epnt"))).status).toBe(
      "ok",
    );
    const reopened = await fetchProject();
    const pipe = reopened.hydraulicModel.assets.get(IDS.P1) as Pipe;
    expect(pipe.leakArea).toBe(2.5);
    expect(pipe.leakExpansion).toBe(0.04);

    await applyChangeSetToDb(change, "reverse");
    const restored = (await fetchProject()).hydraulicModel.assets.get(
      IDS.P1,
    ) as Pipe;
    expect(restored.leakArea).toBe(1.2);
    expect(restored.leakExpansion).toBe(0.02);
  });

  it("round-trips level-opening controls in the main model and scenario deltas", async () => {
    const control = buildLevelOpening({
      linkId: IDS.V1,
      tankId: IDS.T1,
      level: { open: 2, close: 8 },
      continuous: false,
    });
    const model = aModel();
    model.controls = [control];
    await importProject({
      newDb: true,
      hydraulicModel: model,
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    const changedControl = {
      ...control,
      level: { open: 3, close: 7 },
      continuous: true,
    };
    const change = changeAssetControl(model, {
      assetId: IDS.V1,
      control: changedControl,
    });
    await withTransaction("save-control-scenario", (db) => {
      db.exec(
        "INSERT INTO scenarios (scenario_id, name, number, delta) VALUES (?, ?, ?, ?)",
        { bind: ["scenario-1", "Tank control", 1, change.bytes] },
      );
    });
    const blob = await exportDb();
    expect((await openProject(new File([blob], "controls.epnt"))).status).toBe(
      "ok",
    );
    const reopened = await fetchProject();
    expect(reopened.hydraulicModel.controls).toEqual([control]);
    const rows = (await withTransaction("read-control-scenario", (db) =>
      db.exec("SELECT delta FROM scenarios WHERE scenario_id = ?", {
        bind: ["scenario-1"],
        returnValue: "resultRows",
      }),
    )) as Uint8Array[][];
    const restoredChange = ChangeSet.fromBytes(rows[0][0]);
    applyChangeSet(
      reopened.hydraulicModel,
      restoredChange,
      "forward",
      reopened.factories.labelManager,
    );
    expect(reopened.hydraulicModel.controls).toEqual([changedControl]);
    await applyChangeSetToDb(restoredChange, "forward");
    expect((await fetchProject()).hydraulicModel.controls).toEqual([
      changedControl,
    ]);
    await applyChangeSetToDb(restoredChange, "reverse");
    expect((await fetchProject()).hydraulicModel.controls).toEqual([control]);
  });

  it("rejects files whose version skips required custom project columns", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: aModel(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("foreign-project-format", (db) => {
      db.exec("ALTER TABLE project DROP COLUMN pump_definitions");
      db.exec("ALTER TABLE pumps DROP COLUMN pump_definition_id");
      db.exec("PRAGMA user_version = 31");
    });
    const blob = await exportDb();

    expect(
      await openProject(new File([blob], "foreign-format.epnt")),
    ).toMatchObject({
      status: "corrupt",
      errorDetails: expect.stringContaining("pump_definitions"),
    });
  });
});

function aModel() {
  const model = HydraulicModelBuilder.with()
    .aJunction(IDS.J1)
    .aJunction(IDS.J2)
    .aPipe(IDS.P1, {
      startNodeId: IDS.J1,
      endNodeId: IDS.J2,
      leakArea: 1.2,
      leakExpansion: 0.02,
    })
    .aPump(IDS.PU1, {
      startNodeId: IDS.J1,
      endNodeId: IDS.J2,
      pumpDefinitionId: "1",
    })
    .aTank(IDS.T1)
    .aValve(IDS.V1, { startNodeId: IDS.J2, endNodeId: IDS.T1, kind: "pcv" })
    .build();
  model.pumpDefinitions = [createDefaultPumpDefinition("1", "Booster")];
  return model;
}
