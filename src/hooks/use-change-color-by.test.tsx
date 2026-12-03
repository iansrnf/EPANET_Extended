import { act, cleanup, renderHook } from "@testing-library/react";
import { Provider } from "jotai";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { Unit } from "@epanet-js/quantity";
import { setInitialState } from "src/__helpers__/state";
import { changeRampName } from "src/map/symbology/range-color-rule";
import { isSimulationProperty } from "src/map/symbology/symbology-data-source";
import {
  supportedNodeProperties,
  supportedLinkProperties,
  type SupportedProperty,
} from "src/map/symbology/symbology-types";
import {
  simulationDerivedAtom,
  simulationResultsDerivedAtom,
} from "src/state/derived-branch-state";
import {
  defaultPropertyColorConfigs,
  linkSymbologyAtom,
  nodeSymbologyAtom,
  savedSymbologiesAtom,
  useSymbologyState,
} from "src/state/map-symbology";
import { projectSettingsAtom } from "src/state/project-settings";
import { useChangeColorBy } from "./use-change-color-by";

afterEach(cleanup);

describe("change color by before simulation", () => {
  it.each(["node", "link"] as const)(
    "initializes every supported %s property with usable ranges and units",
    async (geometryType) => {
      const { store, result } = renderSymbology(geometryType);
      const activeAtom =
        geometryType === "node" ? nodeSymbologyAtom : linkSymbologyAtom;
      const properties =
        geometryType === "node"
          ? supportedNodeProperties
          : supportedLinkProperties;

      expect(store.get(simulationDerivedAtom)).toEqual({ status: "idle" });
      expect(store.get(simulationResultsDerivedAtom)).toBeNull();

      for (const property of properties) {
        await act(() => result.current.changeColorBy(property));
        const rule = store.get(activeAtom).colorRule!;

        expect(rule).toMatchObject({
          property,
          unit: expectedUnits[property],
          rampName: defaultPropertyColorConfigs[property].rampName,
        });
        expect(rule.colors.length).toBeGreaterThanOrEqual(3);
        expect(rule.colors.every((color) => typeof color === "string")).toBe(
          true,
        );
        expect(rule.breaks).toHaveLength(rule.colors.length - 1);
        expect(rule.breaks.every(Number.isFinite)).toBe(true);
        expect(rule.breaks).toEqual([...rule.breaks].sort((a, b) => a - b));
        if (isSimulationProperty(property) && property !== "waterTrace") {
          expect(rule.mode).toBe("manual");
        }
      }

      expect(store.get(simulationDerivedAtom)).toEqual({ status: "idle" });
      expect(store.get(simulationResultsDerivedAtom)).toBeNull();
      expect(store.get(projectSettingsAtom).units.pressure).toBe("bar");
    },
  );

  it("keeps customized ranges, ramps, and labels when switching without results", async () => {
    for (const geometryType of ["node", "link"] as const) {
      const { store, result, unmount } = renderSymbology(geometryType);
      const activeAtom =
        geometryType === "node" ? nodeSymbologyAtom : linkSymbologyAtom;
      const property = geometryType === "node" ? "pressurePsi" : "flow";
      const otherProperty = geometryType === "node" ? "head" : "velocity";
      await act(() => result.current.changeColorBy(property));
      const initial = store.get(activeAtom);
      const customizedRule = {
        ...changeRampName(initial.colorRule!, "Emrld", true),
        mode: "manual" as const,
        breaks: [1, 5, 25, 75],
      };
      const customized = {
        ...initial,
        colorRule: customizedRule,
        labelRule: property,
      };
      act(() => {
        if (geometryType === "node") {
          result.current.updateNodeSymbology(customized);
        } else {
          result.current.updateLinkSymbology(customized);
        }
      });

      await act(() => result.current.changeColorBy(otherProperty));
      expect(store.get(activeAtom).labelRule).toBe(property);
      expect(store.get(savedSymbologiesAtom).get(property)?.colorRule).toBe(
        customizedRule,
      );
      await act(() => result.current.changeColorBy(null));
      expect(store.get(activeAtom)).toMatchObject({
        colorRule: null,
        labelRule: property,
      });
      await act(() => result.current.changeColorBy(property));

      expect(store.get(activeAtom).colorRule).toBe(customizedRule);
      expect(store.get(activeAtom).labelRule).toBe(property);
      expect(store.get(simulationResultsDerivedAtom)).toBeNull();
      unmount();
    }
  });
});

const expectedUnits: Record<SupportedProperty, Unit> = {
  elevation: "m",
  pressure: "bar",
  pressurePsi: "psi",
  minPressure: "bar",
  minPressurePsi: "psi",
  maxPressure: "bar",
  maxPressurePsi: "psi",
  actualDemand: "l/s",
  head: "m",
  flow: "l/s",
  leakage: "l/s",
  leakArea: "mm^2/100m",
  velocity: "m/s",
  unitHeadloss: "m/km",
  diameter: "mm",
  roughness: null,
  waterAge: "h",
  waterTrace: "%",
  chemicalConcentration: "ug/L",
};

const renderSymbology = (geometryType: "node" | "link") => {
  const IDS = { J1: 1, J2: 2, P1: 3 } as const;
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(IDS.J1, { elevation: 10 })
    .aJunction(IDS.J2, { elevation: 30 })
    .aPipe(IDS.P1, {
      startNodeId: IDS.J1,
      endNodeId: IDS.J2,
      diameter: 100,
      roughness: 130,
    })
    .build();
  const store = setInitialState({ hydraulicModel });
  const projectSettings = store.get(projectSettingsAtom);
  store.set(projectSettingsAtom, {
    ...projectSettings,
    units: {
      ...projectSettings.units,
      pressure: "bar",
      chemicalConcentration: "ug/L",
    },
  });
  return {
    store,
    ...renderHook(
      () => ({
        ...useChangeColorBy(geometryType),
        ...useSymbologyState(),
      }),
      {
        wrapper: ({ children }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    ),
  };
};
