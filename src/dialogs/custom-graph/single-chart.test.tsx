import { act, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import type { ECharts, EChartsOption } from "echarts";
import { simulationStepAtom } from "src/state/simulation";
import { SingleChart } from "./single-chart";
import type { AssetTimeSeries, SingleGraphChartProps } from "./types";

const charts = vi.hoisted(() => ({
  instances: [] as ECharts[],
  options: [] as EChartsOption[],
}));

vi.mock("echarts-for-react", async () => {
  const {
    forwardRef,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
  } = await import("react");
  const echarts = await import("echarts");
  type ChartProps = {
    option: EChartsOption;
    replaceMerge?: string;
    onChartReady?: (chart: ECharts) => void;
  };
  return {
    default: forwardRef(function Chart(
      { option, replaceMerge, onChartReady }: ChartProps,
      ref,
    ) {
      const chart = useMemo(() => {
        const instance = echarts.init(null, undefined, {
          renderer: "svg",
          ssr: true,
          width: 960,
          height: 480,
        });
        charts.instances.push(instance);
        return instance;
      }, []);
      charts.options.push(option);
      const readyCallback = useRef(onChartReady);
      readyCallback.current = onChartReady;
      useImperativeHandle(ref, () => ({ getEchartsInstance: () => chart }));
      useLayoutEffect(() => {
        chart.setOption(option, { replaceMerge });
        readyCallback.current?.(chart);
      }, [chart, option, replaceMerge]);
      useEffect(() => () => chart.dispose(), [chart]);
      return <div />;
    }),
  };
});

const IDS = { NODE: 1, LINK: 2, OTHER_NODE: 3 } as const;

type ChartSnapshot = {
  series: {
    id: string;
    data: number[];
    markLine?: { data: { xAxis: number }[] };
  }[];
};

describe("custom graph playback marker", () => {
  beforeEach(() => {
    charts.instances.length = 0;
    charts.options.length = 0;
  });

  it("moves the shared timestep marker without rebuilding pressure or flow data", () => {
    const store = createStore();
    store.set(simulationStepAtom, 1);
    render(
      <Provider store={store}>
        <SingleChart {...chartProps()} />
      </Provider>,
    );
    const chart = charts.instances[0];
    const initial = snapshot(chart);
    const originalSeries = initial.series.map(({ id, data }) => ({ id, data }));
    const option = charts.options[0];
    const initialSvg = chart.renderToSVGString();
    const setOption = vi.spyOn(chart, "setOption");

    expect(initial.series[0].markLine?.data).toEqual([{ xAxis: 1 }]);
    act(() => store.set(simulationStepAtom, 2));

    expect(snapshot(chart).series[0].markLine?.data).toEqual([{ xAxis: 2 }]);
    expect(
      snapshot(chart).series.map(({ id, data }) => ({ id, data })),
    ).toEqual(originalSeries);
    expect(chart.renderToSVGString()).not.toBe(initialSvg);
    expect(charts.options.every((current) => current === option)).toBe(true);
    expect(setOption).toHaveBeenCalledTimes(1);
    expect(setOption).toHaveBeenCalledWith({
      series: [{ id: `asset-${IDS.NODE}`, markLine: { data: [{ xAxis: 2 }] } }],
    });
  });

  it.each([null, -1, 3, 0.5, NaN])(
    "clears the marker for an unavailable timestep: %s",
    (step) => {
      const store = createStore();
      store.set(simulationStepAtom, 1);
      render(
        <Provider store={store}>
          <SingleChart {...chartProps()} />
        </Provider>,
      );
      const chart = charts.instances[0];
      const data = snapshot(chart).series.map(({ id, data }) => ({ id, data }));

      act(() => store.set(simulationStepAtom, step));

      expect(snapshot(chart).series[0].markLine?.data).toEqual([]);
      expect(
        snapshot(chart).series.map(({ id, data }) => ({ id, data })),
      ).toEqual(data);
    },
  );

  it("restores the current marker after a property or selected asset changes", () => {
    const store = createStore();
    store.set(simulationStepAtom, 2);
    const renderChart = (props: SingleGraphChartProps) => (
      <Provider store={store}>
        <SingleChart {...props} />
      </Provider>
    );
    const { rerender } = render(renderChart(chartProps()));
    const chart = charts.instances[0];

    rerender(
      renderChart({
        ...chartProps(),
        yAxisLabel: "Head (m)",
        seriesData: [series(IDS.OTHER_NODE, [20, 25, 30])],
      }),
    );

    expect(charts.instances).toHaveLength(1);
    expect(
      snapshot(chart).series.map(({ id, data }) => ({ id, data })),
    ).toEqual([{ id: `asset-${IDS.OTHER_NODE}`, data: [20, 25, 30] }]);
    expect(snapshot(chart).series[0].markLine?.data).toEqual([{ xAxis: 2 }]);
  });

  it("handles empty series without creating a chart and restores the current timestep", () => {
    const store = createStore();
    store.set(simulationStepAtom, 1);
    const renderChart = (seriesData: AssetTimeSeries[]) => (
      <Provider store={store}>
        <SingleChart {...chartProps()} seriesData={seriesData} />
      </Provider>
    );
    const { rerender } = render(renderChart([]));
    expect(charts.instances).toHaveLength(0);

    rerender(renderChart(chartProps().seriesData));

    expect(snapshot(charts.instances[0]).series[0].markLine?.data).toEqual([
      { xAxis: 1 },
    ]);
  });
});

const chartProps = (): SingleGraphChartProps => ({
  seriesData: [series(IDS.NODE, [10, 15, 20]), series(IDS.LINK, [5, 6, 7])],
  yAxisLabel: "Pressure (m)",
  decimals: 2,
  unitLabel: "m",
  showXAxisLabels: true,
});

const series = (assetId: number, values: number[]): AssetTimeSeries => ({
  assetId,
  label: String(assetId),
  timeSeries: {
    values: new Float32Array(values),
    intervalsCount: values.length,
    intervalSeconds: 3600,
  },
});

const snapshot = (chart: ECharts): ChartSnapshot =>
  chart.getOption() as ChartSnapshot;
