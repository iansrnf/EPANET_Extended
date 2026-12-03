import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import { getSimulationClockTime } from "src/lib/simulation-clock-time";
import { defaultSimulationSettings } from "./simulation-settings";
import { buildSimulationInp, buildSimulationInpBytes } from "./build-inp";

it("keeps the timeline clock and leakage in string and byte simulation inputs", () => {
  const IDS = { R1: 1, J1: 2, P1: 3 } as const;
  const model = HydraulicModelBuilder.with()
    .aReservoir(IDS.R1, { head: 100 })
    .aJunction(IDS.J1)
    .aPipe(IDS.P1, {
      startNodeId: IDS.R1,
      endNodeId: IDS.J1,
      leakArea: 2,
      leakExpansion: 0.1,
    })
    .build();
  const options = {
    simulationSettings: defaultSimulationSettings,
    units: defaultProjectSettings.units,
    headlossFormula: defaultProjectSettings.headlossFormula,
    startClockTime: getSimulationClockTime(
      new Date(2026, 11, 3, 17, 50, 12).getTime(),
    ),
  };
  const text = buildSimulationInp(model, options);
  const bytes = new TextDecoder().decode(
    buildSimulationInpBytes(model, options),
  );

  expect(bytes).toBe(text);
  expect(text).toContain("Start Clocktime\t17:50:12");
  expect(text).toContain("[LEAKAGE]");
  expect(text).toContain(`${IDS.P1}\t2\t0.1`);
});
