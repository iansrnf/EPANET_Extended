import type { AnyLayer } from "mapbox-gl";
import type { MapEngine } from "@epanet-js/map";

export type TemporarySourceId = "ephemeral" | "asset-hover" | "highlights";

export class TemporarySourceVisibility {
  private readonly layersBySource = new Map<string, string[]>([
    ["ephemeral", []],
    ["asset-hover", []],
    ["highlights", []],
  ]);
  private readonly populatedSources = new Set<TemporarySourceId>();

  constructor(layers: AnyLayer[]) {
    for (const layer of layers) {
      if (!("source" in layer) || typeof layer.source !== "string") continue;
      const layerIds = this.layersBySource.get(layer.source);
      if (!layerIds || layer.layout?.visibility === "none") continue;
      layerIds.push(layer.id);
      layer.layout = { ...layer.layout, visibility: "none" };
    }
  }

  setPopulated(map: MapEngine, source: TemporarySourceId, populated: boolean) {
    if (this.populatedSources.has(source) === populated) return;
    const layerIds = this.layersBySource.get(source)!;
    if (populated) {
      map.showLayers(layerIds);
      this.populatedSources.add(source);
    } else {
      map.hideLayers(layerIds);
      this.populatedSources.delete(source);
    }
  }
}
