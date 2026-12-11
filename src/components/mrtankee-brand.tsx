import clsx from "clsx";
import { useTranslate } from "src/hooks/use-translate";

export const MrtankeeBrand = ({
  variant = "welcome",
  compact = false,
}: {
  variant?: "welcome" | "map";
  compact?: boolean;
}) => {
  const translate = useTranslate();

  return (
    <span
      className={clsx(
        "gscwd-product-brand",
        variant === "map" && "gscwd-map-product-brand",
        compact && "gscwd-product-compact",
      )}
    >
      <img
        src="/images/mrtankee-small.gif"
        alt=""
        width={96}
        height={87}
        className="gscwd-product-logo"
      />
      <span className="gscwd-product-copy">
        <span className="gscwd-product-name">{translate("mrtankee.name")}</span>
        <span className="gscwd-product-description">
          {translate("mrtankee.description")}
        </span>
      </span>
    </span>
  );
};
