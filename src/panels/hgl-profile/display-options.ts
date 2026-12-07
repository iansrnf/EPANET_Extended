import { supportedPressureUnits } from "@epanet-js/project-settings";
import { convertTo, type PressureUnit, type Unit } from "@epanet-js/quantity";

export type ProfileDisplayOptions = {
  showElevation: boolean;
  showHgl: boolean;
  showPressure: boolean;
  pressureUnit: PressureUnit | "project";
};

export const DEFAULT_PROFILE_DISPLAY_OPTIONS: ProfileDisplayOptions = {
  showElevation: true,
  showHgl: true,
  showPressure: true,
  pressureUnit: "project",
};

export const pressureUnitChoices =
  supportedPressureUnits.filter(isPressureUnit);

export function isProfilePressureUnit(
  value: string,
): value is ProfileDisplayOptions["pressureUnit"] {
  return (
    value === "project" || pressureUnitChoices.some((unit) => unit === value)
  );
}

export function convertProfilePressure(
  value: number | null,
  sourceUnit: Unit,
  targetUnit: Unit,
): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const source = resolvePressureUnit(sourceUnit);
  const target = resolvePressureUnit(targetUnit);
  if (source === null || target === null) return null;

  try {
    const converted = convertTo({ value, unit: source }, target);
    return Number.isFinite(converted) ? converted : null;
  } catch {
    return null;
  }
}

function isPressureUnit(unit: Unit): unit is PressureUnit {
  return unit !== null && supportedPressureUnits.includes(unit);
}

function resolvePressureUnit(unit: Unit): PressureUnit | null {
  if (unit === "m") return "mwc";
  if (unit === "ft") return "fwc";
  return isPressureUnit(unit) ? unit : null;
}
