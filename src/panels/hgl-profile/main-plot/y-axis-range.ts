import { HglRange, ProfilePoint } from "../chart-data";

export type YAxisRange = {
  min: number;
  max: number;
  interval: number;
};

export type ComputeYAxisRangeParams = {
  points: ProfilePoint[];
  terrainData: [number, number | null][] | null;
  hglRanges: (HglRange | null)[] | null;
  showElevation?: boolean;
  showHgl?: boolean;
};

export function computeYAxisRange({
  points,
  terrainData,
  hglRanges,
  showElevation = true,
  showHgl = true,
}: ComputeYAxisRangeParams): YAxisRange {
  const vals: number[] = [];
  points.forEach((p, i) => {
    if (showElevation && p.elevation !== null) vals.push(p.elevation);
    if (showHgl && p.head !== null) vals.push(p.head);
    const r = showHgl ? hglRanges?.[i] : null;
    if (r) {
      vals.push(r.minHead);
      vals.push(r.maxHead);
    }
  });
  if (showElevation && terrainData) {
    terrainData.forEach(([, v]) => {
      if (v !== null && v !== undefined) vals.push(v);
    });
  }
  if (vals.length === 0) return { min: 0, max: 100, interval: 100 / 9 };
  const dataMin = Math.min(...vals);
  const dataMax = Math.max(...vals);
  const span = dataMax - dataMin;
  if (span < 1) {
    const center = dataMin + span / 2;
    return { min: center - 0.5, max: center + 0.5, interval: 1 / 9 };
  }
  const yMax = dataMax + span * 0.08;
  return { min: dataMin, max: yMax, interval: (yMax - dataMin) / 9 };
}
