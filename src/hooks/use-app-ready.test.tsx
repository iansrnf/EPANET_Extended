import { act, renderHook } from "@testing-library/react";
import { AuthMockProvider } from "src/__helpers__/auth-mock";
import { useFeatureFlagsReady } from "./use-feature-flags";
import { useLocale } from "./use-locale";
import { useAppReady } from "./use-app-ready";

let authReady = true;
let localeReady = true;
let flagsReady = true;

describe("useAppReady", () => {
  beforeEach(() => {
    authReady = true;
    localeReady = true;
    flagsReady = true;
    vi.mocked(useFeatureFlagsReady).mockImplementation(() => flagsReady);
    vi.mocked(useLocale).mockImplementation(() => ({
      locale: "en",
      isI18nReady: localeReady,
      setLocale: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for actual completion without cycling", async () => {
    vi.useFakeTimers();
    const { result, rerender } = renderStartup({
      isDbReady: true,
      areWorkersReady: false,
    });

    expect(result.current).toMatchObject({
      progress: 80,
      currentStep: "workers",
      isReady: false,
    });

    await act(() => vi.advanceTimersByTimeAsync(30000));

    expect(result.current).toMatchObject({
      progress: 80,
      currentStep: "workers",
      isReady: false,
    });

    rerender({ isDbReady: true, areWorkersReady: true });
    await act(() => vi.advanceTimersByTimeAsync(30000));

    expect(result.current).toMatchObject({
      progress: 100,
      currentStep: "ready",
      isReady: true,
    });
  });

  it("counts tasks that finish out of order", () => {
    authReady = false;
    localeReady = false;
    flagsReady = false;
    const { result, rerender } = renderStartup({
      isDbReady: false,
      areWorkersReady: false,
    });

    expect(result.current).toMatchObject({ progress: 0, currentStep: "auth" });

    rerender({ isDbReady: false, areWorkersReady: true });
    expect(result.current).toMatchObject({ progress: 20, currentStep: "auth" });

    flagsReady = true;
    localeReady = true;
    rerender({ isDbReady: false, areWorkersReady: true });
    expect(result.current).toMatchObject({ progress: 60, currentStep: "auth" });

    authReady = true;
    rerender({ isDbReady: false, areWorkersReady: true });
    expect(result.current).toMatchObject({
      progress: 80,
      currentStep: "database",
      isReady: false,
    });
  });

  it.each(["auth", "featureFlags", "i18n"])(
    "waits for %s when everything else is ready",
    (pendingStep) => {
      authReady = pendingStep !== "auth";
      flagsReady = pendingStep !== "featureFlags";
      localeReady = pendingStep !== "i18n";
      const { result } = renderStartup({
        isDbReady: true,
        areWorkersReady: true,
      });

      expect(result.current).toMatchObject({
        progress: 80,
        currentStep: pendingStep,
        isReady: false,
      });
    },
  );
});

const renderStartup = (initialProps: {
  isDbReady: boolean;
  areWorkersReady: boolean;
}) =>
  renderHook(
    ({ isDbReady, areWorkersReady }) => useAppReady(isDbReady, areWorkersReady),
    {
      initialProps,
      wrapper: ({ children }) => (
        <AuthMockProvider isLoaded={authReady}>{children}</AuthMockProvider>
      ),
    },
  );
