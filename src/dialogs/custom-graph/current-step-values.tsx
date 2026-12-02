import { memo } from "react";
import { useAtomValue } from "jotai";
import { localizeDecimal } from "@epanet-js/i18n";
import { useLocale } from "src/hooks/use-locale";
import { useTranslate } from "src/hooks/use-translate";
import { simulationStepAtom } from "src/state/simulation";
import type { SingleGraphChartProps } from "./types";

type CurrentStepValuesProps = Pick<
  SingleGraphChartProps,
  "seriesData" | "decimals" | "unitLabel" | "valueFormatter"
>;

export const CurrentStepValues = memo(function CurrentStepValues({
  seriesData,
  decimals,
  unitLabel,
  valueFormatter,
}: CurrentStepValuesProps) {
  const currentStep = useAtomValue(simulationStepAtom);
  const { locale } = useLocale();
  const translate = useTranslate();

  return (
    <div
      role="group"
      aria-label={translate("customGraph.currentValues")}
      tabIndex={0}
      className="flex items-center gap-3 min-w-0 max-w-full sm:max-w-xs overflow-x-auto rounded border px-2 py-1 text-size-base"
    >
      <span className="shrink-0 text-size-small text-subtle">
        {translate("customGraph.currentValues")}
      </span>
      {seriesData.map(({ assetId, label, timeSeries }) => {
        const value =
          currentStep !== null &&
          Number.isInteger(currentStep) &&
          currentStep >= 0 &&
          currentStep < timeSeries.intervalsCount &&
          currentStep < timeSeries.values.length
            ? timeSeries.values[currentStep]
            : undefined;
        const displayValue =
          value !== undefined && Number.isFinite(value)
            ? valueFormatter
              ? valueFormatter(value)
              : localizeDecimal(value, { decimals, locale })
            : "—";

        return (
          <div
            key={assetId}
            className="flex shrink-0 items-baseline gap-2 whitespace-nowrap"
          >
            <span className="max-w-24 truncate text-subtle" title={label}>
              {label}
            </span>
            <output
              aria-label={label}
              aria-live="off"
              className="font-semibold tabular-nums"
            >
              {displayValue}
              {displayValue !== "—" && unitLabel ? ` ${unitLabel}` : ""}
            </output>
          </div>
        );
      })}
    </div>
  );
});
