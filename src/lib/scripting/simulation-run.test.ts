import { runSimulation } from "src/simulation";
import { InMemoryStorage, isOPFSAvailable } from "src/infra/storage";
import {
  canKeepScriptSimulation,
  clearScriptRun,
  createScriptSimulationRunner,
  type ScriptSimulationRecord,
} from "./simulation-run";

vi.mock("src/simulation", () => ({ runSimulation: vi.fn() }));
vi.mock("src/infra/app-instance", () => ({ getAppId: () => "app" }));
vi.mock("src/lib/id", () => ({ nanoid: () => "run" }));
vi.mock("src/infra/storage", async (original) => ({
  ...(await original<typeof import("src/infra/storage")>()),
  isOPFSAvailable: vi.fn(),
}));

const START_TIMESTAMP = new Date(2026, 10, 19, 14, 23, 45).getTime();
const completed = () => ({
  status: "success" as const,
  report: "Completed",
  metadata: new ArrayBuffer(0),
});

const aRunner = () => {
  const runs = new Map<string, ScriptSimulationRecord>();
  const state = { running: false, finished: false };
  const simulate = createScriptSimulationRunner({
    runQuality: false,
    startTimestamp: START_TIMESTAMP,
    runs,
    isFinished: () => state.finished,
    isSimulationRunning: () => state.running,
    setSimulating: (running) => {
      state.running = running;
    },
    scenarioKey: () => "main",
  });
  return { runs, state, simulate };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isOPFSAvailable).mockResolvedValue(false);
  vi.mocked(runSimulation).mockImplementation(
    async (_inp, _appId, _progress, _flags, _scenario, _runId, storage) => {
      await storage?.save("results", new Uint8Array([1, 2, 3]).buffer);
      return completed();
    },
  );
});

describe("script simulation storage", () => {
  it("retains owned memory for promotion without advertising a file location", async () => {
    const first = aRunner();
    const second = aRunner();

    const result = await first.simulate("[END]");
    await second.simulate("[END]");

    const run = first.runs.get("run")!;
    const other = second.runs.get("run")!;
    expect(result.location).toBeNull();
    expect(run.startTimestamp).toBe(START_TIMESTAMP);
    expect(run.resultsStorage).toBeInstanceOf(InMemoryStorage);
    expect(run.resultsStorage).not.toBe(other.resultsStorage);
    expect(
      new Uint8Array(await run.resultsStorage!.readSlice("results", 0, 3)),
    ).toEqual(new Uint8Array([1, 2, 3]));

    await clearScriptRun(run);
    expect(() => run.resultsStorage!.getSize("results")).toThrow();
    expect(await other.resultsStorage!.getSize("results")).toBe(3);
    await clearScriptRun(other);
  });

  it("retains the OPFS locator when browser storage is available", async () => {
    vi.mocked(isOPFSAvailable).mockResolvedValue(true);
    const runner = aRunner();

    const result = await runner.simulate("[END]");

    expect(result.location).toEqual({
      appId: "app",
      scenarioKey: "main",
      runId: "run",
    });
    expect(runner.runs.get("run")?.resultsStorage).toBeUndefined();
    expect(runSimulation).toHaveBeenCalledWith(
      "[END]",
      "app",
      undefined,
      { runQuality: false },
      "main",
      "run",
      undefined,
    );
  });

  it("clears a completed memory run when cancellation finishes the script first", async () => {
    let finish: (() => void) | undefined;
    let storage: InMemoryStorage | undefined;
    vi.mocked(runSimulation).mockImplementation(
      async (
        _inp,
        _appId,
        _progress,
        _flags,
        _scenario,
        _runId,
        resultsStorage,
      ) => {
        storage = resultsStorage as InMemoryStorage;
        await storage.save("results", new ArrayBuffer(8));
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return completed();
      },
    );
    const runner = aRunner();
    const pending = runner.simulate("[END]");
    await vi.waitFor(() => expect(finish).toBeDefined());

    runner.state.finished = true;
    finish!();
    const result = await pending;

    expect(result.location).toBeNull();
    expect(runner.runs.size).toBe(0);
    expect(storage!.getCount()).toBe(0);
    expect(runner.state.running).toBe(false);
  });

  it("blocks overlapping runs and releases the running guard after failure", async () => {
    let fail: ((error: Error) => void) | undefined;
    let storage: InMemoryStorage | undefined;
    vi.mocked(runSimulation).mockImplementation(
      async (
        _inp,
        _appId,
        _progress,
        _flags,
        _scenario,
        _runId,
        resultsStorage,
      ) => {
        storage = resultsStorage as InMemoryStorage;
        await storage.save("partial", new ArrayBuffer(8));
        return new Promise((_resolve, reject) => {
          fail = reject;
        });
      },
    );
    const runner = aRunner();
    const pending = runner.simulate("[END]");
    const failed = expect(pending).rejects.toThrow("Stopped");
    await vi.waitFor(() => expect(fail).toBeDefined());

    await expect(runner.simulate("[END]")).rejects.toThrow("already running");
    fail!(new Error("Stopped"));
    await failed;

    expect(runner.state.running).toBe(false);
    expect(runner.runs.size).toBe(0);
    expect(storage!.getCount()).toBe(0);
    expect(runSimulation).toHaveBeenCalledTimes(1);
  });
});

describe("script simulation promotion", () => {
  const run = {
    location: { appId: "app", scenarioKey: "main", runId: "run" },
    startTimestamp: START_TIMESTAMP,
  };
  const script = {
    areEditsInModel: true,
    hasEdits: false,
    modelVersion: "model",
    settingsVersion: "settings",
  };
  const current = {
    modelVersion: "model",
    settingsVersion: "settings",
    startTimestamp: START_TIMESTAMP,
    scenarioKey: "main",
    isSimulationRunning: false,
  };

  it("keeps the captured timeline and accepted script edits", () => {
    expect(canKeepScriptSimulation(run, script, current)).toBe(true);
    expect(
      canKeepScriptSimulation(
        run,
        { ...script, hasEdits: true },
        {
          ...current,
          modelVersion: "applied-script-edits",
        },
      ),
    ).toBe(true);
    expect(
      canKeepScriptSimulation(
        run,
        { ...script, areEditsInModel: false },
        current,
      ),
    ).toBe(false);
  });

  it.each([
    { modelVersion: "changed-model" },
    { settingsVersion: "changed-settings" },
    { startTimestamp: START_TIMESTAMP + 1000 },
    { scenarioKey: "scenario" },
    { isSimulationRunning: true },
  ])("rejects promotion after a conflicting state change: %j", (changed) => {
    expect(
      canKeepScriptSimulation(run, script, { ...current, ...changed }),
    ).toBe(false);
  });
});
