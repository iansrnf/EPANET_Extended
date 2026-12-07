import type { Unit } from "@epanet-js/quantity";
import type { ProfileLink, ProfilePoint } from "../chart-types";
import { convertProfilePressure } from "../display-options";
import type { YAxisRange } from "./y-axis-range";

export type PressurePlotData = ([number, number | null] | null)[];

export function buildPressureProfile(
  points: ProfilePoint[],
  links: ProfileLink[],
  sourceUnit: Unit,
  targetUnit: Unit,
): { data: PressurePlotData; range: YAxisRange } {
  const data: PressurePlotData = [];
  let min = Infinity;
  let max = -Infinity;

  points.forEach((point, index) => {
    const pressure = convertProfilePressure(
      point.pressure,
      sourceUnit,
      targetUnit,
    );
    data.push([point.cumulativeLength, pressure]);
    if (pressure !== null) {
      min = Math.min(min, pressure);
      max = Math.max(max, pressure);
    }
    const link = links[index];
    if (
      index < points.length - 1 &&
      (link?.type === "pump" || link?.type === "valve")
    ) {
      data.push(null);
    }
  });

  return { data, range: pressureRange(min, max) };
}

export function interpolatePressureProfile(
  x: number,
  data: PressurePlotData,
): number | null {
  for (let index = 0; index < data.length; index++) {
    const current = data[index];
    if (!current) continue;
    if (x === current[0]) return current[1];
    const next = data[index + 1];
    if (!next || x <= current[0] || x >= next[0]) continue;
    if (current[1] === null || next[1] === null) return null;
    const fraction = (x - current[0]) / (next[0] - current[0]);
    return current[1] + (next[1] - current[1]) * fraction;
  }
  return null;
}

function pressureRange(min: number, max: number): YAxisRange {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 100, interval: 100 / 9 };
  }
  const span = max - min;
  if (span < 1) {
    const center = min + span / 2;
    return { min: center - 0.5, max: center + 0.5, interval: 1 / 9 };
  }
  const upper = max + span * 0.08;
  return { min, max: upper, interval: (upper - min) / 9 };
}
