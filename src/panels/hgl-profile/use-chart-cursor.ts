"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import throttle from "lodash/throttle";
import { ProfileLink, ProfilePoint, TerrainPoint } from "./chart-data";
import { PathSegment } from "./path-position";
import {
  findLinkAt,
  getTooltipContent,
  VisibleTooltipContent,
} from "./tooltip-data";
import { isNearMainPlotLine, pickSldSnap, SNAP_PIXEL_THRESHOLD } from "./snap";
import type { SldVisibility } from "./sld/visibility";
import type { PressurePlotData } from "./main-plot/pressure-profile";

const EMPTY_PRESSURE_DATA: PressurePlotData = [];

export { SNAP_PIXEL_THRESHOLD };

export type ChartCursorState = {
  px: number;
  py: number;
  cursorX: number;
  content: VisibleTooltipContent;
} | null;

export type HoverMarker = {
  coordinates: [number, number];
  nodeType?: ProfilePoint["nodeType"];
  linkType?: ProfileLink["type"];
};

interface UseChartCursorParams {
  containerRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<any>;
  points: ProfilePoint[];
  links: ProfileLink[];
  terrain: TerrainPoint[] | null;
  pathSegments: PathSegment[];
  setHoverHighlight: (marker: HoverMarker | null) => void;
  allowEstimates: boolean;
  sldVisibility: SldVisibility;
  showElevation?: boolean;
  showHgl?: boolean;
  showPressure?: boolean;
  pressureData?: PressurePlotData;
}

export function useChartCursor({
  containerRef,
  chartRef,
  points,
  links,
  terrain,
  pathSegments,
  setHoverHighlight,
  allowEstimates,
  sldVisibility,
  showElevation = true,
  showHgl = true,
  showPressure = false,
  pressureData = EMPTY_PRESSURE_DATA,
}: UseChartCursorParams): ChartCursorState {
  const [cursorState, setCursorState] = useState<ChartCursorState>(null);

  const depsRef = useRef({
    points,
    links,
    terrain,
    pathSegments,
    setHoverHighlight,
    allowEstimates,
    sldVisibility,
    showElevation,
    showHgl,
    showPressure,
    pressureData,
  });
  depsRef.current = {
    points,
    links,
    terrain,
    pathSegments,
    setHoverHighlight,
    allowEstimates,
    sldVisibility,
    showElevation,
    showHgl,
    showPressure,
    pressureData,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scheduleHover = throttle(
      (marker: HoverMarker | null) => {
        depsRef.current.setHoverHighlight(marker);
      },
      100,
      { leading: false, trailing: true },
    );

    const getActiveZone = (chart: any) => {
      /* eslint-disable @typescript-eslint/no-unsafe-call,
         @typescript-eslint/no-unsafe-member-access,
         @typescript-eslint/no-unsafe-assignment,
         @typescript-eslint/no-unsafe-return */
      const model = chart.getModel?.();
      const stripRect = model
        ?.getComponent?.("grid", 1)
        ?.coordinateSystem?.getRect?.();
      const mainRect = model
        ?.getComponent?.("grid", 0)
        ?.coordinateSystem?.getRect?.();
      if (!stripRect || !mainRect) return null;
      return {
        x0: mainRect.x as number,
        x1: (mainRect.x + mainRect.width) as number,
        y0: stripRect.y as number,
        y1: (mainRect.y + mainRect.height) as number,
      };
      /* eslint-enable */
    };

    const handleMove = (e: MouseEvent) => {
      const chart = chartRef.current;
      if (!chart) return;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      /* eslint-disable @typescript-eslint/no-unsafe-call,
         @typescript-eslint/no-unsafe-member-access,
         @typescript-eslint/no-unsafe-assignment */
      const zone = getActiveZone(chart);
      if (
        !zone ||
        px < zone.x0 ||
        px > zone.x1 ||
        py < zone.y0 ||
        py > zone.y1
      ) {
        chart.dispatchAction({
          type: "updateAxisPointer",
          currTrigger: "leave",
        });
        chart.getZr().setCursorStyle("default");
        setCursorState(null);
        scheduleHover(null);
        return;
      }
      const result =
        chart.convertFromPixel({ gridIndex: 0 }, [px, py]) ??
        chart.convertFromPixel({ seriesIndex: 0 }, [px, py]);
      const cursorX = Array.isArray(result) ? (result[0] as number) : NaN;
      if (Number.isNaN(cursorX)) {
        chart.dispatchAction({
          type: "updateAxisPointer",
          currTrigger: "leave",
        });
        chart.getZr().setCursorStyle("default");
        setCursorState(null);
        scheduleHover(null);
        return;
      }

      const deps = depsRef.current;
      const snap = pickSldSnap(
        chart,
        deps.points,
        deps.links,
        px,
        deps.sldVisibility,
      );

      const effectivePixelX = snap?.pixelX ?? px;
      chart.dispatchAction({
        type: "updateAxisPointer",
        currTrigger: "mousemove",
        x: effectivePixelX,
        y: py,
      });
      /* eslint-enable */

      /* eslint-disable @typescript-eslint/no-unsafe-call,
         @typescript-eslint/no-unsafe-member-access,
         @typescript-eslint/no-unsafe-assignment */
      const inSldGrid = chart.containPixel({ gridIndex: 1 }, [px, py]);
      const inMainGrid = chart.containPixel({ gridIndex: 0 }, [px, py]);

      let cursorStyle: "pointer" | "grab" | "default" = "default";
      if (snap !== null) {
        cursorStyle = "pointer";
      } else if (inSldGrid) {
        cursorStyle =
          findLinkAt(cursorX, deps.links) !== null ? "pointer" : "grab";
      } else if (inMainGrid) {
        cursorStyle = isNearMainPlotLine(
          chart,
          cursorX,
          py,
          deps.points,
          deps.terrain,
          SNAP_PIXEL_THRESHOLD,
          {
            showElevation: deps.showElevation,
            showHgl: deps.showHgl,
            showPressure: deps.showPressure,
            pressureData: deps.pressureData,
          },
        )
          ? "pointer"
          : "grab";
      }
      chart.getZr().setCursorStyle(cursorStyle);
      /* eslint-enable */

      const content = getTooltipContent(
        cursorX,
        snap,
        deps.points,
        deps.links,
        deps.terrain,
        deps.allowEstimates,
        deps.pathSegments,
      );
      if (content.kind === "hidden") {
        setCursorState(null);
        scheduleHover(null);
        return;
      }
      scheduleHover(
        content.coordinates
          ? {
              coordinates: content.coordinates,
              nodeType:
                snap?.kind === "node"
                  ? deps.points[snap.index].nodeType
                  : undefined,
              linkType: snap?.kind === "link" ? snap.link.type : undefined,
            }
          : null,
      );
      setCursorState({ px, py, cursorX: effectivePixelX, content });
    };

    const handleLeave = () => {
      const chart = chartRef.current;
      if (chart) {
        /* eslint-disable @typescript-eslint/no-unsafe-call,
           @typescript-eslint/no-unsafe-member-access */
        chart.dispatchAction({
          type: "updateAxisPointer",
          currTrigger: "leave",
        });
        chart.getZr().setCursorStyle("default");
        /* eslint-enable */
      }
      setCursorState(null);
      scheduleHover(null);
    };

    el.addEventListener("mousemove", handleMove);
    el.addEventListener("mouseleave", handleLeave);
    return () => {
      el.removeEventListener("mousemove", handleMove);
      el.removeEventListener("mouseleave", handleLeave);
      scheduleHover.cancel();
      depsRef.current.setHoverHighlight(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return cursorState;
}
