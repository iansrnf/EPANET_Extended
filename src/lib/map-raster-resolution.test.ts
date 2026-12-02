import type { Style } from "mapbox-gl";
import {
  createRasterTileRequestTransform,
  withLowerRasterTileDetail,
} from "./map-raster-resolution";

describe("raster tile resolution requests", () => {
  it.each([
    ["api.mapbox.com", "webp"],
    ["a.tiles.mapbox.com", "jpg90"],
    ["tiles.mapbox.com", "png"],
  ])(
    "preserves native 512-pixel imagery from %s after the detail adjustment",
    (host, extension) => {
      const transform = requestTransformFor(512);
      const path = `https://${host}/v4/mapbox.satellite/16/42768/22567`;
      const suffix = `.${extension}?access_token=test-token&sku=test-sku`;
      expect(transform(`${path}${suffix}`, "Tile")).toEqual({
        url: `${path}@2x${suffix}`,
      });
    },
  );

  it.each([256, 512])(
    "preserves existing Retina requests for native %d-pixel imagery",
    (tileSize) => {
      const transform = requestTransformFor(tileSize);
      const url =
        "https://api.mapbox.com/v4/mapbox.satellite/16/42768/22567@2x.webp?access_token=test-token";
      expect(transform(url, "Tile")).toEqual({ url });
    },
  );

  it("preserves standard requests for native 256-pixel imagery", () => {
    const transform = requestTransformFor(256);
    const url =
      "https://api.mapbox.com/v4/mapbox.satellite/16/42768/22567.webp?access_token=test-token";
    expect(transform(url, "Tile")).toEqual({ url });
  });

  it.each([
    "https://api.mapbox.com/v4/mapbox.mapbox-terrain-dem-v1/14/100/200@2x.webp?access_token=test-token",
    "https://api.mapbox.com/v4/custom.imagery/14/100/200@2x.webp",
    "https://example.com/v4/mapbox.satellite/14/100/200@2x.jpg",
    "https://tile.googleapis.com/v1/2dtiles/14/100/200?session=test-session&key=test-key",
  ])("preserves unrelated or standard requests: %s", (url) => {
    const transform = requestTransformFor(512);
    expect(transform(url, "Tile")).toEqual({ url });
  });

  it("preserves high-resolution sprites and other non-tile resources", () => {
    const url =
      "https://api.mapbox.com/styles/v1/mapbox/dark-v11/sprite@2x.png?access_token=test-token";
    const transform = requestTransformFor(512);
    expect(transform(url, "SpriteImage")).toEqual({
      url,
    });
  });

  it("keeps resolution policies separate when basemaps change", () => {
    const previousTransform = requestTransformFor(512);
    const nextTransform = requestTransformFor(256);
    const url =
      "https://api.mapbox.com/v4/mapbox.satellite/16/42768/22567.webp?access_token=test-token";
    expect(previousTransform(url, "Tile").url).toContain("22567@2x.webp");
    expect(nextTransform(url, "Tile")).toEqual({ url });
  });

  it("preserves native 512-pixel imagery from explicit Mapbox tile templates", () => {
    const style: Style = {
      version: 8,
      sources: {
        imagery: {
          type: "raster",
          tiles: ["mapbox://tiles/mapbox.satellite/{z}/{x}/{y}.webp"],
          tileSize: 512,
        },
      },
      layers: [{ id: "imagery", type: "raster", source: "imagery" }],
    };
    const transform = createRasterTileRequestTransform(
      withLowerRasterTileDetail(style),
    );
    const url =
      "https://api.mapbox.com/v4/mapbox.satellite/16/42768/22567.webp?access_token=test-token";
    expect(transform(url, "Tile").url).toContain("22567@2x.webp");
  });
});

const requestTransformFor = (tileSize: number) => {
  const style: Style = {
    version: 8,
    sources: {
      imagery: {
        type: "raster",
        url: "mapbox://mapbox.satellite",
        tileSize,
      },
    },
    layers: [{ id: "imagery", type: "raster", source: "imagery" }],
  };
  return createRasterTileRequestTransform(withLowerRasterTileDetail(style));
};
