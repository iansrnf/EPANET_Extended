import { act, cleanup, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { stubLocale } from "src/__helpers__/locale";
import { simulationStepAtom } from "src/state/simulation";
import { CurrentStepValues } from "./current-step-values";
import type { AssetTimeSeries } from "./types";

const IDS = { J1: 1, J2: 2 } as const;

describe("current graph values", () => {
  beforeEach(() => stubLocale("en"));
  afterEach(() => {
    cleanup();
    stubLocale("en");
  });

  it("shows distinct zero and negative values at the shared timestep", () => {
    const seriesData = [
      aSeries(IDS.J1, "J1", [0, 12.345]),
      aSeries(IDS.J2, "J2", [-4.5, -8.126]),
    ];
    const { store } = renderValues({ seriesData, unitLabel: "m", decimals: 2 });

    expect(
      screen.getByRole("group", { name: "Current values" }),
    ).toContainElement(screen.getByLabelText("J1"));
    expect(screen.getByLabelText("J1")).toHaveTextContent(/^0 m$/);
    expect(screen.getByLabelText("J2")).toHaveTextContent(/^-4\.5 m$/);
    expect(screen.getByLabelText("J1")).toHaveAttribute("aria-live", "off");

    act(() => store.set(simulationStepAtom, 1));

    expect(screen.getByLabelText("J1")).toHaveTextContent(/^12\.35 m$/);
    expect(screen.getByLabelText("J2")).toHaveTextContent(/^-8\.13 m$/);
  });

  it("updates data, units, and precision when the graph attribute changes", () => {
    const { rerender } = renderValues({
      seriesData: [aSeries(IDS.J1, "J1", [1234.567])],
      unitLabel: "m",
      decimals: 2,
    });
    expect(screen.getByLabelText("J1")).toHaveTextContent(/^1,234\.57 m$/);

    rerender(
      <CurrentStepValues
        seriesData={[aSeries(IDS.J1, "J1", [87.654])]}
        unitLabel="l/s"
        decimals={1}
      />,
    );

    expect(screen.getByLabelText("J1")).toHaveTextContent(/^87\.7 l\/s$/);
  });

  it("switches to status formatting and follows playback", () => {
    const valueFormatter = vi.fn((value: number) =>
      value === 1 ? "Open" : "Closed",
    );
    const seriesData = [aSeries(IDS.J1, "J1", [0, 1])];
    const { store, rerender } = renderValues({
      seriesData,
      unitLabel: "m",
      decimals: 3,
    });
    expect(screen.getByLabelText("J1")).toHaveTextContent(/^0 m$/);
    rerender(
      <CurrentStepValues
        seriesData={seriesData}
        unitLabel=""
        decimals={0}
        valueFormatter={valueFormatter}
      />,
    );
    expect(screen.getByLabelText("J1")).toHaveTextContent(/^Closed$/);

    act(() => store.set(simulationStepAtom, 1));

    expect(screen.getByLabelText("J1")).toHaveTextContent(/^Open$/);
    expect(valueFormatter).toHaveBeenLastCalledWith(1);
  });

  it("uses the current locale for decimal and grouping separators", () => {
    stubLocale("es");
    renderValues({
      seriesData: [aSeries(IDS.J1, "J1", [12345.567])],
      unitLabel: "m",
      decimals: 2,
    });

    expect(screen.getByLabelText("J1")).toHaveTextContent(/^12\.345,57 m$/);
  });

  it("shows unavailable for invalid steps and either series boundary", () => {
    const { store } = renderValues({
      seriesData: [
        aSeries(IDS.J1, "J1", [10, 20, 30], 1),
        aSeries(IDS.J2, "J2", [40], 3),
      ],
      unitLabel: "m",
      decimals: 2,
    });
    expect(screen.getByLabelText("J1")).toHaveTextContent(/^10 m$/);
    expect(screen.getByLabelText("J2")).toHaveTextContent(/^40 m$/);

    for (const step of [null, -1, 0.5, NaN, Infinity, 1, 3]) {
      act(() => store.set(simulationStepAtom, step));
      expect(screen.getByLabelText("J1")).toHaveTextContent(/^—$/);
      expect(screen.getByLabelText("J2")).toHaveTextContent(/^—$/);
    }
  });

  it("does not format nonfinite samples as values", () => {
    const valueFormatter = vi.fn(() => "Open");
    const { store } = renderValues({
      seriesData: [aSeries(IDS.J1, "J1", [NaN, Infinity, -Infinity])],
      unitLabel: "",
      decimals: 2,
      valueFormatter,
    });

    for (const step of [0, 1, 2]) {
      act(() => store.set(simulationStepAtom, step));
      expect(screen.getByLabelText("J1")).toHaveTextContent(/^—$/);
    }
    expect(valueFormatter).not.toHaveBeenCalled();
  });
});

const renderValues = (
  props: React.ComponentProps<typeof CurrentStepValues>,
) => {
  const store = createStore();
  store.set(simulationStepAtom, 0);
  return {
    store,
    ...render(<CurrentStepValues {...props} />, {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    }),
  };
};

const aSeries = (
  assetId: number,
  label: string,
  values: number[],
  intervalsCount = values.length,
): AssetTimeSeries => ({
  assetId,
  label,
  timeSeries: {
    values: new Float32Array(values),
    intervalsCount,
    intervalSeconds: 3600,
  },
});
