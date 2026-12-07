import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildTileDescriptor,
  queryClient,
  type CanvasSetupFn,
} from "@epanet-js/elevations";
import {
  fetchMapboxElevations,
  mapboxElevationSource,
} from "./mapbox-elevations";

const firstPoint = { lng: 120, lat: 6 };
const nearbyPoint = { lng: 120.0001, lat: 6.0001 };
const otherPoint = { lng: 121, lat: 6 };

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("Mapbox profile elevations", () => {
  it("fetches and decodes once per tile, preserving point order, zeros and units", async () => {
    const firstUrl = buildTileDescriptor(
      firstPoint.lng,
      firstPoint.lat,
      mapboxElevationSource,
    ).url;
    const fetch = vi.fn<typeof globalThis.fetch>((url) =>
      Promise.resolve(new Response(url === firstUrl ? "0" : "10")),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas, release } = fakeCanvas();
    const points = [firstPoint, otherPoint, nearbyPoint];

    expect(await fetchMapboxElevations(points, "m", { setUpCanvas })).toEqual([
      0, 10, 0,
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(setUpCanvas).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/v4/mapbox.terrain-rgb/14/"),
    );

    const feet = await fetchMapboxElevations(points, "ft", { setUpCanvas });

    expect(feet[0]).toBe(0);
    expect(feet[1]).toBeCloseTo(32.8084, 4);
    expect(feet[2]).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("isolates Mapbox data from other elevation-source tile caches", async () => {
    const { queryKey } = buildTileDescriptor(
      firstPoint.lng,
      firstPoint.lat,
      mapboxElevationSource,
    );
    queryClient.setQueryData(queryKey, new Blob(["999"]));
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response("10")),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas } = fakeCanvas();

    expect(
      await fetchMapboxElevations([firstPoint], "m", { setUpCanvas }),
    ).toEqual([10]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("uses cached tiles offline and leaves uncached points unresolved", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response("10")),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas } = fakeCanvas();
    await fetchMapboxElevations([firstPoint], "m", { setUpCanvas });
    fetch.mockClear();

    const elevations = await fetchMapboxElevations(
      [firstPoint, otherPoint],
      "m",
      { offline: true, setUpCanvas },
    );

    expect(elevations).toEqual([10, null]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a failed tile unavailable without losing other tiles", async () => {
    const firstUrl = buildTileDescriptor(
      firstPoint.lng,
      firstPoint.lat,
      mapboxElevationSource,
    ).url;
    const fetch = vi.fn<typeof globalThis.fetch>((url) =>
      Promise.resolve(
        url === firstUrl
          ? new Response(null, { status: 404 })
          : new Response("10"),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas, release } = fakeCanvas();

    expect(
      await fetchMapboxElevations([firstPoint, otherPoint], "m", {
        setUpCanvas,
      }),
    ).toEqual([null, 10]);
    expect(setUpCanvas).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it("limits concurrent tiles and discards pending results after cancellation", async () => {
    const completeRequests: (() => void)[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>(
      () =>
        new Promise((resolve) => {
          completeRequests.push(() => resolve(new Response("10")));
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas } = fakeCanvas();
    const controller = new AbortController();
    const pending = fetchMapboxElevations(
      [-150, -60, 0, 60, 120].map((lng) => ({ lng, lat: 6 })),
      "m",
      { signal: controller.signal, setUpCanvas },
    );

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    controller.abort();
    completeRequests.forEach((complete) => complete());

    expect(await pending).toEqual([null, null, null, null, null]);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(setUpCanvas).not.toHaveBeenCalled();
  });

  it("releases decoded images when reading pixels fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("10"))),
    );
    const release = vi.fn();
    const setUpCanvas: CanvasSetupFn = () =>
      Promise.resolve({
        img: { close: release } as unknown as CanvasImageSource,
        ctx: {
          drawImage: vi.fn(),
          getImageData: () => {
            throw new Error("Unreadable pixels");
          },
        },
      });

    expect(
      await fetchMapboxElevations([firstPoint], "m", { setUpCanvas }),
    ).toEqual([null]);
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects invalid coordinates and wraps longitude to the same Mapbox tile", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response("10")),
    );
    vi.stubGlobal("fetch", fetch);
    const { setUpCanvas } = fakeCanvas();

    const elevations = await fetchMapboxElevations(
      [
        firstPoint,
        { lng: NaN, lat: 6 },
        { lng: 120, lat: Infinity },
        { lng: 120, lat: 90 },
        { lng: 480, lat: 6 },
      ],
      "m",
      { setUpCanvas },
    );

    expect(elevations).toEqual([10, null, null, null, 10]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(setUpCanvas).toHaveBeenCalledOnce();
  });
});

function fakeCanvas() {
  const release = vi.fn();
  const setUpCanvas = vi.fn<CanvasSetupFn>(async (blob, size) => {
    const encoded = Math.round((Number(await blob.text()) + 10000) * 10);
    const pixels = new Uint8ClampedArray(size * size * 4);
    for (let index = 0; index < pixels.length; index += 4) {
      pixels[index] = (encoded >> 16) & 255;
      pixels[index + 1] = (encoded >> 8) & 255;
      pixels[index + 2] = encoded & 255;
      pixels[index + 3] = 255;
    }
    return {
      img: { close: release } as unknown as CanvasImageSource,
      ctx: {
        drawImage: vi.fn(),
        getImageData: () => ({ data: pixels }) as ImageData,
      },
    };
  });
  return { setUpCanvas, release };
}
