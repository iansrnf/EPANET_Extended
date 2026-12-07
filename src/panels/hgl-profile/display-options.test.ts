import { describe, expect, it } from "vitest";
import type { Unit } from "@epanet-js/quantity";
import {
  convertProfilePressure,
  isProfilePressureUnit,
} from "./display-options";

describe("profile pressure conversion", () => {
  it.each([
    { value: 10, source: "mwc", target: "psi", expected: 14.2229461214 },
    { value: 10, source: "fwc", target: "psi", expected: 4.3351539778 },
    { value: 100, source: "kPa", target: "psi", expected: 14.5037680789 },
    { value: 1, source: "bar", target: "psi", expected: 14.5037680789 },
    { value: 14.2229461214, source: "psi", target: "mwc", expected: 10 },
  ] satisfies {
    value: number;
    source: Unit;
    target: Unit;
    expected: number;
  }[])(
    "converts $value $source to $target",
    ({ value, source, target, expected }) => {
      expect(convertProfilePressure(value, source, target)).toBeCloseTo(
        expected,
        4,
      );
    },
  );

  it("round-trips pressure without display rounding", () => {
    const psi = convertProfilePressure(42.5, "mwc", "psi");
    expect(convertProfilePressure(psi, "psi", "mwc")).toBeCloseTo(42.5, 10);
  });

  it("accepts the simulation metadata water-column aliases", () => {
    expect(convertProfilePressure(10, "m", "psi")).toBe(
      convertProfilePressure(10, "mwc", "psi"),
    );
    expect(convertProfilePressure(10, "ft", "psi")).toBe(
      convertProfilePressure(10, "fwc", "psi"),
    );
    expect(convertProfilePressure(10, "psi", "m")).toBe(
      convertProfilePressure(10, "psi", "mwc"),
    );
    expect(convertProfilePressure(10, "psi", "ft")).toBe(
      convertProfilePressure(10, "psi", "fwc"),
    );
  });

  it("preserves zero and negative gauge pressure", () => {
    expect(convertProfilePressure(0, "mwc", "psi")).toBe(0);
    expect(convertProfilePressure(-10, "mwc", "psi")).toBeCloseTo(
      -14.2229461214,
      4,
    );
    expect(convertProfilePressure(-3.5, "psi", "psi")).toBe(-3.5);
  });

  it.each([null, NaN, Infinity, -Infinity])("keeps %s unavailable", (value) => {
    expect(convertProfilePressure(value, "mwc", "psi")).toBeNull();
  });

  it.each([
    { source: null, target: "psi" },
    { source: "mwc", target: null },
    { source: "m^3", target: "psi" },
    { source: "psi", target: "l/s" },
    { source: "unknown" as Unit, target: "psi" },
  ] satisfies { source: Unit; target: Unit }[])(
    "rejects unsupported conversion from $source to $target",
    ({ source, target }) => {
      expect(convertProfilePressure(10, source, target)).toBeNull();
    },
  );

  it("keeps an overflowing conversion unavailable", () => {
    expect(convertProfilePressure(Number.MAX_VALUE, "mwc", "kPa")).toBeNull();
  });
});

describe("profile pressure-unit choices", () => {
  it.each(["project", "psi", "kPa", "bar", "mwc", "fwc"])(
    "accepts %s",
    (value) => expect(isProfilePressureUnit(value)).toBe(true),
  );

  it.each(["m", "ft", "unknown", "", "PSI"])("rejects %s", (value) => {
    expect(isProfilePressureUnit(value)).toBe(false);
  });
});
