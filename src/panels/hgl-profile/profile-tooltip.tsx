"use client";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { localizeDecimal } from "@epanet-js/i18n";
import type { Unit } from "@epanet-js/quantity";
import { VisibleTooltipContent } from "./tooltip-data";
import { ChartCursorState } from "./use-chart-cursor";
import { ELEVATION_COLOR, HGL_COLOR, PRESSURE_COLOR } from "./main-plot/series";
import { convertProfilePressure } from "./display-options";

const CURSOR_OFFSET = 12;
const EDGE_PADDING = 4;

interface ProfileTooltipProps {
  state: ChartCursorState;
  containerRef: RefObject<HTMLDivElement | null>;
  translate: (key: string) => string;
  elevationUnitLabel: string;
  pressureUnitLabel: string;
  pressureSourceUnit: Unit;
  pressureDisplayUnit: Unit;
  showElevation?: boolean;
  showHgl?: boolean;
  showPressure?: boolean;
  lengthUnitLabel: string;
  elevationDecimals: number;
  pressureDecimals: number;
  lengthDecimals: number;
  isUnprojected: boolean;
}

export function ProfileTooltip({
  state,
  containerRef,
  translate,
  elevationUnitLabel,
  pressureUnitLabel,
  pressureSourceUnit,
  pressureDisplayUnit,
  showElevation = true,
  showHgl = true,
  showPressure = true,
  lengthUnitLabel,
  elevationDecimals,
  pressureDecimals,
  lengthDecimals,
  isUnprojected,
}: ProfileTooltipProps) {
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!state) return;
    const tooltipEl = tooltipRef.current;
    const containerEl = containerRef.current;
    if (!tooltipEl || !containerEl) return;
    const tooltipWidth = tooltipEl.offsetWidth;
    const tooltipHeight = tooltipEl.offsetHeight;
    const containerWidth = containerEl.clientWidth;
    const containerHeight = containerEl.clientHeight;

    let left = state.px + CURSOR_OFFSET;
    if (left + tooltipWidth + EDGE_PADDING > containerWidth) {
      left = state.px - CURSOR_OFFSET - tooltipWidth;
    }
    if (left < EDGE_PADDING) left = EDGE_PADDING;

    let top = state.py + CURSOR_OFFSET;
    if (top + tooltipHeight + EDGE_PADDING > containerHeight) {
      top = state.py - CURSOR_OFFSET - tooltipHeight;
    }
    if (top < EDGE_PADDING) top = EDGE_PADDING;

    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
    tooltipEl.style.visibility = "visible";
  });

  if (!state) return null;

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      className="bg-popover text-default border shadow-md"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        visibility: "hidden",
        pointerEvents: "none",
        borderRadius: 4,
        padding: "6px 8px",
        fontSize: 12,
        lineHeight: 1.5,
        zIndex: 1000,
        whiteSpace: "nowrap",
      }}
    >
      <TooltipBody
        content={state.content}
        translate={translate}
        elevationUnitLabel={elevationUnitLabel}
        pressureUnitLabel={pressureUnitLabel}
        pressureSourceUnit={pressureSourceUnit}
        pressureDisplayUnit={pressureDisplayUnit}
        showElevation={showElevation}
        showHgl={showHgl}
        showPressure={showPressure}
        lengthUnitLabel={lengthUnitLabel}
        elevationDecimals={elevationDecimals}
        pressureDecimals={pressureDecimals}
        lengthDecimals={lengthDecimals}
        isUnprojected={isUnprojected}
      />
    </div>
  );
}

function TooltipBody({
  content,
  translate,
  elevationUnitLabel,
  pressureUnitLabel,
  pressureSourceUnit,
  pressureDisplayUnit,
  showElevation,
  showHgl,
  showPressure,
  lengthUnitLabel,
  elevationDecimals,
  pressureDecimals,
  lengthDecimals,
  isUnprojected,
}: {
  content: VisibleTooltipContent;
  translate: (key: string) => string;
  elevationUnitLabel: string;
  pressureUnitLabel: string;
  pressureSourceUnit: Unit;
  pressureDisplayUnit: Unit;
  showElevation: boolean;
  showHgl: boolean;
  showPressure: boolean;
  lengthUnitLabel: string;
  elevationDecimals: number;
  pressureDecimals: number;
  lengthDecimals: number;
  isUnprojected: boolean;
}) {
  const pressure = convertProfilePressure(
    content.pressure,
    pressureSourceUnit,
    pressureDisplayUnit,
  );
  return (
    <>
      <strong>
        {content.kind === "node"
          ? content.label
          : (content.linkLabel ?? translate("hglProfile.estimated"))}
      </strong>
      {content.kind === "estimated" && content.linkLabel !== null && (
        <em style={{ opacity: 0.7, fontStyle: "italic", marginLeft: 4 }}>
          ({translate("hglProfile.estimated")})
        </em>
      )}
      <Row
        label={translate("hglProfile.distance")}
        value={content.cumulativeLength}
        unit={lengthUnitLabel}
        decimals={lengthDecimals}
      />
      {content.coordinates && (
        <>
          <Row
            label={isUnprojected ? "X" : translate("hglProfile.xCoordinate")}
            value={content.coordinates[0]}
            decimals={6}
          />
          <Row
            label={isUnprojected ? "Y" : translate("hglProfile.yCoordinate")}
            value={content.coordinates[1]}
            decimals={6}
          />
        </>
      )}
      {showElevation && (
        <Row
          color={ELEVATION_COLOR}
          label={translate("hglProfile.elevation")}
          value={content.elevation}
          unit={elevationUnitLabel}
          decimals={elevationDecimals}
        />
      )}
      {showHgl && content.hgl !== null && (
        <Row
          color={HGL_COLOR}
          label={translate("hglProfile.hgl")}
          value={content.hgl}
          unit={elevationUnitLabel}
          decimals={elevationDecimals}
        />
      )}
      {showPressure && content.pressure !== null && (
        <Row
          color={PRESSURE_COLOR}
          label={translate("pressure")}
          value={pressure}
          unit={pressureUnitLabel}
          decimals={pressureDecimals}
        />
      )}
    </>
  );
}

function Row({
  color,
  label,
  value,
  unit,
  decimals,
}: {
  color?: string;
  label: string;
  value: number | null;
  unit?: string;
  decimals: number;
}) {
  const formatted = value === null ? "—" : localizeDecimal(value, { decimals });
  return (
    <div>
      <Dot color={color} />
      {label}: {formatted}
      {unit && value !== null ? ` ${unit}` : ""}
    </div>
  );
}

function Dot({ color }: { color?: string }) {
  return (
    <span
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        background: color ?? "transparent",
        marginRight: 4,
        borderRadius: "50%",
      }}
    />
  );
}
