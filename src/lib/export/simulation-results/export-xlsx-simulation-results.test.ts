import * as XLSX from "xlsx";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { EPSResultsReader } from "src/simulation";
import { TimeSeries } from "src/simulation/epanet/eps-results-reader";
import { FileSystemHelpers } from "src/infra/storage";
import { exportXlsxSimulationResults } from "./export-xlsx-simulation-results";
import { NUM_DECIMAL_PLACES } from "../constants";

describe("exportXlsxSimulationResults", () => {
  beforeEach(() => {
    vi.spyOn(FileSystemHelpers, "isFileSystemAccessSupported").mockReturnValue(
      false,
    );
    vi.spyOn(FileSystemHelpers, "triggerDownload").mockResolvedValue(undefined);
  });

  it("writes data to the provided file handle", async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with().aJunction(IDS.J1).build();
    const { fileHandle, getBuffer } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {});

    await exportXlsxSimulationResults("my-network", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    expect(getBuffer().length).toBeGreaterThan(0);
  });

  it("creates one sheet per metric with display names", async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with().aJunction(IDS.J1).build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {});

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: ["flow", "status"],
    });

    const wb = getWorkbook();
    expect(wb.SheetNames).toEqual(["Pressure", "Flow", "Status"]);
  });

  it("writes header row with id, type, and HH:MM timestep columns", async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with().aJunction(IDS.J1).build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(3, 5400, {});

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    const wb = getWorkbook();
    const rows = sheetRows(wb, "Pressure");
    expect(rows[0]).toEqual(["id", "type", "00:00", "01:30", "03:00"]);
  });

  it.each([
    ["m", 10, 14.22295],
    ["ft", 10, 4.33515],
    ["kPa", 100, 14.5038],
    ["bar", 1, 14.5038],
    ["psi", 10, 10],
  ] as const)(
    "exports labeled PSI pressure from recorded %s units without changing source values",
    async (pressureUnit, pressure, expectedPsi) => {
      const IDS = { J1: 1 } as const;
      const model = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { label: "J1" })
        .build();
      const source = makeTimeSeries([pressure, 0, -pressure]);
      const reader = makeResultsReader(
        3,
        3600,
        {
          [`${IDS.J1}:pressure`]: source,
          [`${IDS.J1}:head`]: makeTimeSeries([100, 101, 102]),
        },
        pressureUnit,
      );
      const { fileHandle, getWorkbook } = makeFileHandle();

      await exportXlsxSimulationResults("net", fileHandle, model, reader, {
        nodeProperties: ["pressure", "head"],
        linkProperties: [],
        nodePressureUnit: "psi",
      });

      const workbook = getWorkbook();
      expect(workbook.SheetNames).toEqual(["Pressure (psi)", "Head"]);
      const rows = sheetRows(workbook, "Pressure (psi)");
      expect(rows[0]).toEqual([
        "id",
        "type",
        "00:00 (psi)",
        "01:00 (psi)",
        "02:00 (psi)",
      ]);
      expect(rows[1][2]).toBeCloseTo(expectedPsi, 3);
      expect(rows[1][3]).toBe(0);
      expect(rows[1][4]).toBeCloseTo(-expectedPsi, 3);
      expect(sheetRows(workbook, "Head")).toEqual([
        ["id", "type", "00:00", "01:00", "02:00"],
        ["J1", "junction", 100, 101, 102],
      ]);
      expect(Array.from(source.values)).toEqual([pressure, 0, -pressure]);
      expect(reader.iterateTimeSeries).toHaveBeenCalledOnce();
    },
  );

  it("writes node metrics only for nodes and link metrics only for links", async () => {
    const IDS = { J1: 1, P1: 2 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .aPipe(IDS.P1, { startNodeId: IDS.J1, label: "P1" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.J1}:pressure`]: makeTimeSeries([10]),
      [`${IDS.P1}:pressure`]: makeTimeSeries([99]),
      [`${IDS.J1}:flow`]: makeTimeSeries([99]),
      [`${IDS.P1}:flow`]: makeTimeSeries([5]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: ["flow"],
    });

    const wb = getWorkbook();

    const pressureRows = sheetRows(wb, "Pressure");
    expect(pressureRows).toHaveLength(2);
    expect(pressureRows[1][0]).toBe("J1");

    const flowRows = sheetRows(wb, "Flow");
    expect(flowRows).toHaveLength(2);
    expect(flowRows[1][0]).toBe("P1");
  });

  it("writes nodes and links on the water quality sheet", async () => {
    const IDS = { J1: 1, P1: 2 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .aPipe(IDS.P1, { startNodeId: IDS.J1, label: "P1" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.J1}:waterQuality`]: makeTimeSeries([1]),
      [`${IDS.P1}:waterQuality`]: makeTimeSeries([2]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["waterQuality"],
      linkProperties: ["waterQuality"],
    });

    const rows = sheetRows(getWorkbook(), "Water Quality");
    expect(rows).toHaveLength(3);
    expect(rows[1][0]).toBe("J1");
    expect(rows[2][0]).toBe("P1");
  });

  it("maps status to closed when value is less than 3 and open when 3 or more", async () => {
    const IDS = { J1: 1, P1: 2, P2: 3 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aPipe(IDS.P1, { startNodeId: IDS.J1, label: "P1" })
      .aPipe(IDS.P2, { startNodeId: IDS.J1, label: "P2" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.P1}:status`]: makeTimeSeries([2]),
      [`${IDS.P2}:status`]: makeTimeSeries([3]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: [],
      linkProperties: ["status"],
    });

    const wb = getWorkbook();
    const rows = sheetRows(wb, "Status");
    expect(rows[1][2]).toBe("closed");
    expect(rows[2][2]).toBe("open");
  });

  it(`formats numeric values with ${NUM_DECIMAL_PLACES} decimal places`, async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.J1}:pressure`]: makeTimeSeries([1.23456]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    const wb = getWorkbook();
    const rows = sheetRows(wb, "Pressure");
    expect(String(rows[1][2])).toBe(
      (1.2345600128173828).toFixed(NUM_DECIMAL_PLACES),
    );
  });

  it("skips assets not in selection when selection is non-empty", async () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .aJunction(IDS.J2, { label: "J2" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.J1}:pressure`]: makeTimeSeries([10]),
      [`${IDS.J2}:pressure`]: makeTimeSeries([20]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      selectedAssets: new Set([IDS.J1]),
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    const wb = getWorkbook();
    const rows = sheetRows(wb, "Pressure");
    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toBe("J1");
  });

  it("skips assets where time series is null", async () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .aJunction(IDS.J2, { label: "J2" })
      .build();
    const { fileHandle, getWorkbook } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {
      [`${IDS.J1}:pressure`]: makeTimeSeries([10]),
    });

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    const wb = getWorkbook();
    const rows = sheetRows(wb, "Pressure");
    expect(rows).toHaveLength(2);
  });

  it("calls onProgress for each asset per metric", async () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .build();
    const { fileHandle } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {});
    const onProgress = vi.fn();

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure", "head"],
      linkProperties: [],
      onProgress,
    });

    expect(onProgress).toHaveBeenCalledTimes(4);
    expect(onProgress).toHaveBeenNthCalledWith(1, 25, "pressure");
    expect(onProgress).toHaveBeenNthCalledWith(2, 50, "pressure");
    expect(onProgress).toHaveBeenNthCalledWith(3, 75, "head");
    expect(onProgress).toHaveBeenNthCalledWith(4, 100, "head");
  });

  it("closes the stream after writing", async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with().aJunction(IDS.J1).build();
    const { fileHandle, getClose } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {});

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    expect(getClose()).toHaveBeenCalledOnce();
  });

  it("triggers download when FileSystem Access API is not supported", async () => {
    const IDS = { J1: 1 } as const;
    const model = HydraulicModelBuilder.with().aJunction(IDS.J1).build();
    const { fileHandle } = makeFileHandle();
    const reader = makeResultsReader(1, 3600, {});

    await exportXlsxSimulationResults("net", fileHandle, model, reader, {
      nodeProperties: ["pressure"],
      linkProperties: [],
    });

    expect(FileSystemHelpers.triggerDownload).toHaveBeenCalledWith(
      "net-export.xlsx",
      fileHandle,
    );
  });
});

function sheetRows(workbook: XLSX.WorkBook, sheetName: string): unknown[][] {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
}

const makeFileHandle = () => {
  const chunks: Uint8Array[] = [];
  const write = vi.fn((chunk: Uint8Array) => {
    chunks.push(new Uint8Array(chunk));
    return Promise.resolve();
  });
  const close = vi.fn(() => Promise.resolve());
  const abort = vi.fn(() => Promise.resolve());

  const fileHandle = {
    createWritable: vi.fn(() =>
      Promise.resolve({
        write,
        close,
        abort,
      } as unknown as FileSystemWritableFileStream),
    ),
  } as unknown as FileSystemFileHandle;

  const getBuffer = () => {
    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    const result = Buffer.alloc(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  };

  const getWorkbook = () => {
    const buffer = getBuffer();
    return XLSX.read(buffer, { type: "buffer" });
  };

  const getClose = () => close;

  return { fileHandle, getBuffer, getWorkbook, getClose };
};

const makeResultsReader = (
  timestepCount: number,
  reportingTimeStep: number,
  data: Record<string, TimeSeries | null>,
  pressureUnits: EPSResultsReader["pressureUnits"] = "m",
): EPSResultsReader =>
  ({
    timestepCount,
    reportingTimeStep,
    pressureUnits,
    iterateTimeSeries: vi.fn(
      async (
        assets: Map<
          number,
          { id: number; type: string; isLink: boolean; label: string }
        >,
        metrics: string[],
        onResult: (
          metric: string,
          asset: { id: number; type: string; isLink: boolean; label: string },
          ts: TimeSeries | null,
        ) => Promise<void>,
      ) => {
        for (const metric of metrics) {
          for (const asset of assets.values()) {
            await onResult(
              metric,
              asset,
              data[`${asset.id}:${metric}`] ?? null,
            );
          }
        }
      },
    ),
  }) as unknown as EPSResultsReader;

const makeTimeSeries = (values: number[]): TimeSeries => ({
  values: new Float32Array(values),
  intervalsCount: values.length,
  intervalSeconds: 3600,
});
