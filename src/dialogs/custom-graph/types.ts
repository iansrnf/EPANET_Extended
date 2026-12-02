import { QuantityProperty } from "@epanet-js/project-settings";
import { TimeSeries } from "src/simulation/epanet/eps-results-reader";
import type { Unit } from "@epanet-js/quantity";

export type NodeProperty = "pressure" | "pressurePsi" | "head";
export type LinkProperty =
  "flow" | "flowAbsolute" | "velocity" | "headloss" | "status";

export type QualityProperty =
  "waterAge" | "waterTrace" | "chemicalConcentration";

export interface PropertyOption<T extends string> {
  value: T;
  labelKey: string;
  quantityKey?: QuantityProperty;
  unit?: Unit;
}

export interface CustomGraphChartProps {
  seriesData: AssetTimeSeries[];
  nodeCount: number;
  nodeYAxisLabel: string;
  linkYAxisLabel: string;
  nodeDecimals: number;
  linkDecimals: number;
  unitLabels: string[];
  linkValueFormatter?: (value: number) => string;
}

export interface SingleGraphChartProps {
  seriesData: AssetTimeSeries[];
  yAxisLabel: string;
  decimals: number;
  unitLabel: string;
  showXAxisLabels: boolean;
  valueFormatter?: (value: number) => string;
}

export interface AssetTimeSeries {
  assetId: number;
  label: string;
  timeSeries: TimeSeries;
}
