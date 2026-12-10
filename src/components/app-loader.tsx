import clsx from "clsx";
import { useId } from "react";
import enTranslations from "../../public/locales/en/translation.json";
import { GscwdBrand } from "./gscwd-brand";

type AppLoaderProps = {
  progress?: number;
  description?: string;
};

export const AppLoader = ({
  progress,
  description = enTranslations.appLoading.application,
}: AppLoaderProps = {}) => {
  const descriptionId = useId();

  return (
    <div className="min-h-dvh flex items-center justify-center bg-popover py-6">
      <div className="w-full text-center max-w-xl mx-auto px-6">
        <div className="flex justify-center">
          <GscwdBrand variant="splash" logoSrc="/images/mrtankee.gif" />
        </div>
        <div
          role="progressbar"
          aria-label={enTranslations.loading}
          aria-describedby={descriptionId}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="w-full mt-6"
        >
          <div className="w-full bg-track rounded-full h-2">
            <div
              className={clsx(
                "bg-accent h-2 rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
                progress === undefined &&
                  "animate-pulse motion-reduce:animate-none",
              )}
              style={{
                width: progress === undefined ? "33%" : `${progress}%`,
              }}
            />
          </div>
        </div>
        <p
          id={descriptionId}
          role="status"
          aria-atomic="true"
          className="mt-3 min-h-12 text-size-base text-subtle"
        >
          {description}
        </p>
      </div>
    </div>
  );
};
