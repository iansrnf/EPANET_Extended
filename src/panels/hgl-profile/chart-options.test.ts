import { describe, expect, it } from "vitest";
import type {
  EChartsOption,
  GridComponentOption,
  YAxisComponentOption,
} from "echarts";
import {
  buildProfileChartOption,
  profileGridTopOffset,
  type ProfileChartOptionParams,
} from "./chart-options";

describe("profile chart fractional axes", () => {
  it("keeps narrow HGL ranges and positive tick intervals on both grids", () => {
    const minHead = 83.817;
    const maxHead = 83.818;
    const option = buildProfileChartOption({
      series: [],
      xTickPositions: [0, 100],
      xMax: 100,
      yMin: minHead,
      yMax: maxHead,
      yInterval: 0.0001,
      profileGridTop: profileGridTopOffset(true),
      lengthDecimals: 0,
      elevationDecimals: 3,
    });
    const axes = option.yAxis as {
      min: number;
      max: number;
      interval: number;
    }[];

    for (const axis of axes) {
      expect(axis.max).toBeGreaterThan(axis.min);
      expect(axis.interval).toBeGreaterThan(0);
      expect(axis.min).toBeLessThanOrEqual(minHead);
      expect(axis.max).toBeGreaterThanOrEqual(maxHead);
    }
  });
});

describe("profile pressure axis", () => {
  it("uses an independent fractional pressure range and selected unit", () => {
    const axes = yAxes(
      buildOption({
        showPressure: true,
        pressureRange: { min: 44.8911, max: 44.8919, interval: 0.0001 },
        pressureUnitLabel: "psi",
        pressureLabel: "Pressure",
        pressureDecimals: 4,
      }),
    );

    expect(axes[0]).toMatchObject({ min: 10, max: 90, interval: 10 });
    expect(axes[2]).toMatchObject({
      gridIndex: 0,
      position: "right",
      show: true,
      min: 44.8911,
      max: 44.8919,
      interval: 0.0001,
      name: "Pressure (psi)",
      axisLine: { onZero: false },
      axisLabel: { show: true, hideOverlap: true, color: "#38bdf8" },
    });
    const format = axes[2].axisLabel?.formatter as (value: number) => string;
    expect(format(44.8915)).toBe("44.8915");
  });

  it("reserves matching pressure-label space for the main and network grids", () => {
    const option = buildOption({
      showPressure: true,
      pressureRange: { min: -1.5, max: 125.5, interval: 12.7 },
      pressureUnitLabel: "kPa",
    });
    const axes = yAxes(option);
    const grids = option.grid as GridComponentOption[];
    const pressure = axes[2];
    const mirrored = axes[3];

    expect(pressure.gridIndex).toBe(0);
    expect(mirrored.gridIndex).toBe(1);
    expect(mirrored).toMatchObject({
      position: pressure.position,
      show: true,
      min: pressure.min,
      max: pressure.max,
      interval: pressure.interval,
      name: pressure.name,
      nameGap: pressure.nameGap,
      nameLocation: pressure.nameLocation,
      nameRotate: pressure.nameRotate,
      axisLabel: {
        show: true,
        fontSize: pressure.axisLabel?.fontSize,
        margin: pressure.axisLabel?.margin,
        formatter: pressure.axisLabel?.formatter,
        hideOverlap: true,
        color: "transparent",
      },
      axisTick: { show: true, length: pressure.axisTick?.length },
      axisLine: { show: true, lineStyle: { color: "transparent" } },
      nameTextStyle: {
        fontSize: pressure.nameTextStyle?.fontSize,
        color: "transparent",
      },
      splitLine: { show: false },
    });
    expect(grids[0].left).toBe(grids[1].left);
    expect(grids[0].right).toBe(grids[1].right);
  });

  it("hides pressure axes and removes their extra margin by default", () => {
    const option = buildOption();
    const axes = yAxes(option);
    const grids = option.grid as GridComponentOption[];

    expect(axes.slice(2)).toHaveLength(2);
    for (const axis of axes.slice(2)) {
      expect(axis).toMatchObject({
        show: false,
        name: "",
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false },
        splitLine: { show: false },
      });
    }
    expect(grids[0].right).toBe(18);
    expect(grids[1].right).toBe(18);
    expect(axes[0].axisLabel?.show).toBe(true);
    expect(axes[1].axisLabel?.show).toBe(true);
  });

  it("shows only pressure ticks and grid lines when height curves are hidden", () => {
    const axes = yAxes(
      buildOption({
        showPressure: true,
        showHeight: false,
        pressureUnitLabel: "bar",
        pressureRange: { min: 1, max: 3, interval: 0.25 },
      }),
    );

    for (const axis of axes.slice(0, 2)) {
      expect(axis).toMatchObject({
        axisLabel: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
      });
    }
    expect(axes[2]).toMatchObject({
      show: true,
      name: "Pressure (bar)",
      min: 1,
      max: 3,
      interval: 0.25,
      splitLine: { show: true },
    });
    expect(axes[3].axisLabel?.show).toBe(true);
    expect(axes[3].splitLine?.show).toBe(false);
  });
});

function buildOption(overrides: Partial<ProfileChartOptionParams> = {}) {
  return buildProfileChartOption({
    series: [],
    xTickPositions: [0, 100],
    xMax: 100,
    yMin: 10,
    yMax: 90,
    yInterval: 10,
    profileGridTop: profileGridTopOffset(true),
    lengthDecimals: 0,
    elevationDecimals: 2,
    ...overrides,
  });
}

function yAxes(
  option: EChartsOption,
): Extract<YAxisComponentOption, { type?: "value" }>[] {
  return option.yAxis as Extract<YAxisComponentOption, { type?: "value" }>[];
}
