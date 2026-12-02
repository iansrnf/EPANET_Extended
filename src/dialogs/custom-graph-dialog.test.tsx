import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@epanet-js/ui-kit";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { Asset } from "@epanet-js/hydraulic-model";
import { setInitialState } from "src/__helpers__/state";
import { SimulationSettingsBuilder } from "src/__helpers__/simulation-settings-builder";
import { CommandContainer } from "src/commands/__helpers__/command-container";
import { SimulationTimeline } from "src/components/simulation-timeline";
import type { EPSResultsReader } from "src/simulation";
import type { TimeSeries } from "src/simulation/epanet/eps-results-reader";
import { USelection } from "src/selection";
import { dialogAtom } from "src/state/dialog";
import { simulationStepAtom } from "src/state/simulation";
import { simulationPlaybackAtom } from "src/state/simulation-playback";
import { setTimestepAtom } from "src/state/simulation-step";
import { projectSettingsAtom } from "src/state/project-settings";

vi.mock("./custom-graph/custom-graph-chart", () => ({
  CustomGraphChart: () => <div />,
}));

const IDS = { J1: 1, J2: 2, P1: 3 } as const;

describe("custom graph timeline", () => {
  it("converts the selected pressure attribute and current timestep value to psi", async () => {
    const { store } = renderGraph("node");
    const dialog = await openGraph(store);
    const graph = within(dialog);
    const selector = graph.getByRole("combobox");

    expect(selector).toHaveTextContent("Pressure (m)");
    await userEvent.click(selector);
    await userEvent.click(
      screen.getByRole("option", { name: "Pressure (psi)" }),
    );

    const currentValue = () =>
      within(graph.getByRole("group", { name: "Current values" })).getByRole(
        "status",
      );
    await waitFor(() =>
      expect(currentValue()).toHaveTextContent(/^14\.223 psi$/),
    );
    act(() => store.set(setTimestepAtom, 1));
    expect(currentValue()).toHaveTextContent(/^28\.446 psi$/);
    expect(selector).toHaveTextContent("Pressure (psi)");

    act(() => {
      const settings = store.get(projectSettingsAtom);
      store.set(projectSettingsAtom, {
        ...settings,
        units: { ...settings.units, pressure: "psi" },
      });
    });
    await userEvent.click(selector);
    expect(
      screen.getAllByRole("option", { name: "Pressure (psi)" }),
    ).toHaveLength(1);
    expect(currentValue()).toHaveTextContent(/^28\.446 psi$/);
  });

  it("keeps the graph open after outside interactions and Escape until X is clicked", async () => {
    const { store } = renderGraph("node");
    const dialog = await openGraph(store);

    fireEvent.pointerDown(document.body, { button: 0, pointerType: "mouse" });
    fireEvent.click(document.body);
    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(store.get(dialogAtom)).toEqual({ type: "customGraph" });
    expect(dialog).toBeInTheDocument();
    const closeButtons = within(dialog).getAllByRole("button", {
      name: "Close",
    });
    expect(closeButtons).toHaveLength(1);
    await userEvent.click(closeButtons[0]);
    expect(store.get(dialogAtom)).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each(["node", "link"] as const)(
    "shares playback, seeking, and speed with the main timeline for a %s graph",
    async (kind) => {
      const { store, mainPlay, mainSlider } = renderGraph(kind);
      const dialog = await openGraph(store);
      const graph = within(dialog);
      const slider = graph.getByRole("slider", { name: "Simulation time" });

      await userEvent.click(
        graph.getByRole("button", { name: "Play simulation" }),
      );
      expect(
        store.get(simulationPlaybackAtom).playingAtSpeedMs,
      ).toBeGreaterThan(0);
      expect(mainPlay).toHaveAttribute("aria-label", "Pause playback");
      expect(
        graph.getByRole("button", { name: "Pause playback" }),
      ).toHaveAttribute("aria-pressed", "true");

      act(() => store.set(setTimestepAtom, 1));
      expect(slider).toHaveAttribute("aria-valuenow", "1");
      expect(mainSlider).toHaveAttribute("aria-valuenow", "1");

      await userEvent.click(
        graph.getByRole("button", { name: /Select playback speed/ }),
      );
      expect(store.get(simulationPlaybackAtom).playbackSpeed).toBe("x2");
      await userEvent.click(
        graph.getByRole("button", { name: "Pause playback" }),
      );
      expect(store.get(simulationPlaybackAtom).playingAtSpeedMs).toBe(0);
      expect(mainPlay).toHaveAttribute("aria-label", "Play simulation");

      fireEvent.keyDown(slider, { key: "End" });
      expect(store.get(simulationStepAtom)).toBe(2);
      expect(mainSlider).toHaveAttribute("aria-valuenow", "2");
      expect(
        graph.getByRole("button", { name: "Next timestep" }),
      ).toBeDisabled();
      await userEvent.click(
        graph.getByRole("button", { name: "Previous timestep" }),
      );
      expect(store.get(simulationStepAtom)).toBe(1);

      await userEvent.click(
        graph.getByRole("button", { name: "Play simulation" }),
      );
      await userEvent.click(graph.getByRole("button", { name: "Close" }));
      expect(
        store.get(simulationPlaybackAtom).playingAtSpeedMs,
      ).toBeGreaterThan(0);
      expect(mainPlay).toHaveAttribute("aria-label", "Pause playback");
    },
  );

  it("disables graph playback and seeking without EPS results", async () => {
    const { store } = renderGraph("node", false);
    act(() => store.set(dialogAtom, { type: "customGraph" }));
    const dialog = await screen.findByRole("dialog", { name: "Custom graph" });
    const graph = within(dialog);
    expect(
      graph.getByRole("button", { name: "Play simulation" }),
    ).toBeDisabled();
    expect(
      graph.getByRole("slider", { name: "Simulation time" }),
    ).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(graph.getByRole("slider"), { key: "End" });
    expect(store.get(simulationStepAtom)).toBeNull();
  });
});

const openGraph = async (store: ReturnType<typeof setInitialState>) => {
  act(() => store.set(dialogAtom, { type: "customGraph" }));
  const dialog = await screen.findByRole("dialog", { name: "Custom graph" });
  await waitFor(() =>
    expect(
      within(dialog).getByRole("button", { name: "Play simulation" }),
    ).toBeEnabled(),
  );
  return dialog;
};

const renderGraph = (kind: "node" | "link", hasResults = true) => {
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(IDS.J1)
    .aJunction(IDS.J2)
    .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
    .build();
  const reader = {
    pressureUnits: "m",
    timestepCount: 3,
    reportingTimeStep: 3600,
    qualityType: "none",
    getResultsForTimestep: () => Promise.resolve(null),
    iterateTimeSeries: async (
      assets: Map<number, Asset>,
      metrics: string[],
      onResult: (
        metric: string,
        asset: Asset,
        series: TimeSeries,
      ) => Promise<void>,
    ) => {
      for (const metric of metrics) {
        for (const asset of assets.values()) {
          await onResult(metric, asset, {
            values: new Float32Array([10, 20, 30]),
            intervalsCount: 3,
            intervalSeconds: 3600,
          });
        }
      }
    },
  } as unknown as EPSResultsReader;
  const store = setInitialState({
    hydraulicModel,
    selection: USelection.singleAsset(kind === "node" ? IDS.J1 : IDS.P1),
    simulationSettings: SimulationSettingsBuilder.with()
      .timing({ duration: 7200 })
      .build(),
    simulation: hasResults
      ? {
          status: "success",
          report: "",
          modelVersion: hydraulicModel.version,
          settingsVersion: "",
          epsResultsReader: reader,
        }
      : { status: "idle" },
    simulationStep: hasResults ? 0 : null,
  });
  render(
    <TooltipProvider>
      <CommandContainer store={store}>
        <SimulationTimeline />
      </CommandContainer>
    </TooltipProvider>,
  );
  return {
    store,
    mainPlay: screen.getByRole("button", { name: "Play simulation" }),
    mainSlider: screen.getByRole("slider", { name: "Simulation time" }),
  };
};
