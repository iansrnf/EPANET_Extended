import { useAuth } from "src/hooks/use-auth";
import { useLocale } from "src/hooks/use-locale";
import { useFeatureFlagsReady } from "src/hooks/use-feature-flags";

type LoadingStepId = "auth" | "featureFlags" | "i18n" | "database" | "workers";

type LoadingStep = {
  id: LoadingStepId;
  isComplete: boolean;
};

type AppReadyState = {
  isReady: boolean;
  progress: number;
  currentStep: LoadingStepId | "ready";
  steps: LoadingStep[];
};

export const useAppReady = (
  isDbReady: boolean,
  areWorkersReady: boolean,
): AppReadyState => {
  const { isLoaded: authLoaded } = useAuth();
  const { isI18nReady } = useLocale();
  const featureFlagsReady = useFeatureFlagsReady();

  const steps: LoadingStep[] = [
    {
      id: "auth",
      isComplete: authLoaded,
    },
    {
      id: "featureFlags",
      isComplete: featureFlagsReady,
    },
    {
      id: "i18n",
      isComplete: isI18nReady,
    },
    {
      id: "database",
      isComplete: isDbReady,
    },
    {
      id: "workers",
      isComplete: areWorkersReady,
    },
  ];

  const currentStep = steps.find((step) => !step.isComplete);
  const completedSteps = steps.filter((step) => step.isComplete).length;

  return {
    isReady: currentStep === undefined,
    progress: (completedSteps / steps.length) * 100,
    currentStep: currentStep?.id ?? "ready",
    steps,
  };
};
