import type { AccessorContext, Layer } from "@deck.gl/core";
import type { MapEngine } from "@epanet-js/map";
import type { CustomerPointsOverlay } from "./customer-points";
import { TERRAIN_SOURCE_ID } from "../terrain";

const ACCESSORS = [
  "getPosition",
  "getSourcePosition",
  "getTargetPosition",
  "getPath",
] as const;
const INDEX_ZOOM = 14;
const BATCH_SIZE = 128;
const CLEARANCE = 0.3;

type AccessorName = (typeof ACCESSORS)[number];
type Position = number[];
type AccessorValue = unknown;
type RowRange = { startRow: number; endRow: number };
type Tile = { z: number; x: number; y: number };
type SourceEvent = {
  sourceId?: string;
  sourceDataType?: string;
  coord?: { canonical?: Tile };
};
type Coordinate = {
  key: string;
  longitude: number;
  latitude: number;
  x: number;
  y: number;
  height: number | null;
  generation: number;
  users: Map<AccessorRegistration, Set<number>>;
};
type TileIndex = {
  children: Map<number, TileIndex>;
  coordinates: Set<Coordinate>;
};
type LayerRegistration = {
  input: CustomerPointsOverlay[number];
  output: CustomerPointsOverlay[number];
  previous: Layer | null;
  data: unknown;
  generation: number;
  accessors: Map<AccessorName, AccessorRegistration>;
};
type AccessorRegistration = {
  layer: LayerRegistration;
  name: AccessorName;
  original: AccessorValue;
  wrapper: (object: unknown, info: AccessorContext<unknown>) => unknown;
  rows: Map<number, Set<Coordinate>>;
  active: boolean;
};

const originals = new WeakMap<object, AccessorValue>();
const makeIndex = (): TileIndex => ({
  children: new Map(),
  coordinates: new Set(),
});

export class CustomerPointTerrain {
  private enabled = false;
  private destroyed = false;
  private generation = 0;
  private terrain = "";
  private source = TERRAIN_SOURCE_ID;
  private readonly token = {};
  private readonly layers = new Map<string, LayerRegistration>();
  private readonly coordinates = new Map<string, Coordinate>();
  private readonly index = makeIndex();
  private readonly pending = new Set<Coordinate>();
  private readonly queue = new Set<Coordinate>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly map: MapEngine) {
    map.map.on("sourcedata", this.onSourceData);
  }

  updateLayers(
    layers: CustomerPointsOverlay,
    enabled: boolean,
  ): CustomerPointsOverlay {
    if (this.destroyed || !this.map.isAlive()) return layers;
    const terrain = this.map.map.getTerrain?.();
    const terrainKey = JSON.stringify(terrain ?? null);
    if (enabled !== this.enabled || terrainKey !== this.terrain) {
      this.enabled = enabled;
      this.terrain = terrainKey;
      this.source = terrain?.source ?? TERRAIN_SOURCE_ID;
      this.generation++;
      if (!enabled) this.cancelQueue();
    }

    const ids = new Set(layers.map((layer) => layer.id));
    for (const [id, registration] of this.layers) {
      if (ids.has(id)) continue;
      for (const accessor of registration.accessors.values())
        this.release(accessor);
      this.layers.delete(id);
    }

    return layers.map((layer) => this.wrapLayer(layer));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.map.map.off("sourcedata", this.onSourceData);
    this.cancelQueue();
    for (const registration of this.layers.values())
      for (const accessor of registration.accessors.values()) {
        accessor.active = false;
        accessor.rows.clear();
      }
    this.layers.clear();
    this.coordinates.clear();
    this.index.children.clear();
    this.index.coordinates.clear();
    this.pending.clear();
  }

  private wrapLayer(
    layer: CustomerPointsOverlay[number],
  ): CustomerPointsOverlay[number] {
    let registration = this.layers.get(layer.id);
    if (
      registration?.input === layer &&
      registration.generation === this.generation
    )
      return registration.output;
    if (!registration) {
      registration = {
        input: layer,
        output: layer,
        previous: null,
        data: layer.props.data,
        generation: -1,
        accessors: new Map(),
      };
      this.layers.set(layer.id, registration);
    }

    const props = layer.props as unknown as Record<string, unknown>;
    const updates: Record<string, unknown> = {};
    const updateTriggers = { ...layer.props.updateTriggers };
    for (const name of ACCESSORS) {
      if (props[name] === undefined) continue;
      let original: AccessorValue = props[name];
      while (typeof original === "function" && originals.has(original))
        original = originals.get(original);
      let accessor = registration.accessors.get(name);
      if (
        !accessor ||
        accessor.original !== original ||
        registration.data !== layer.props.data
      ) {
        if (accessor) this.release(accessor);
        accessor = this.makeAccessor(registration, name, original);
        registration.accessors.set(name, accessor);
      }
      updates[name] = accessor.wrapper;
      let trigger = updateTriggers?.[name];
      if (Array.isArray(trigger) && trigger[1] === this.token)
        trigger = trigger[0];
      updateTriggers[name] = [trigger, this.token, this.generation, accessor];
    }

    registration.previous =
      registration.output.getCurrentLayer() ?? registration.previous;
    registration.input = layer;
    registration.data = layer.props.data;
    registration.generation = this.generation;
    registration.output = layer.clone({ ...updates, updateTriggers });
    return registration.output;
  }

  private makeAccessor(
    layer: LayerRegistration,
    name: AccessorName,
    original: AccessorValue,
  ): AccessorRegistration {
    const registration: AccessorRegistration = {
      layer,
      name,
      original,
      rows: new Map(),
      active: true,
      wrapper: (object, info) => {
        const value: unknown =
          typeof original === "function" ? original(object, info) : original;
        if (!this.enabled || this.destroyed || !registration.active)
          return value;
        const coordinates = new Set<Coordinate>();
        const project = (position: unknown) =>
          this.project(position, coordinates);
        const result =
          name === "getPath" && Array.isArray(value)
            ? value.map(project)
            : project(value);
        this.registerRow(registration, info?.index ?? 0, coordinates);
        return result;
      },
    };
    originals.set(registration.wrapper, original);
    return registration;
  }

  private project(value: unknown, coordinates: Set<Coordinate>): unknown {
    if (
      !Array.isArray(value) ||
      value.length < 2 ||
      !Number.isFinite(value[0]) ||
      !Number.isFinite(value[1])
    )
      return value;
    const [longitude, latitude] = value as Position;
    const key = `${longitude},${latitude}`;
    let coordinate = this.coordinates.get(key);
    if (!coordinate) {
      const [x, y] = tilePosition(longitude, latitude);
      coordinate = {
        key,
        longitude,
        latitude,
        x,
        y,
        height: null,
        generation: -1,
        users: new Map(),
      };
      this.coordinates.set(key, coordinate);
      let node = this.index;
      for (let shift = INDEX_ZOOM - 1; shift >= 0; shift--) {
        const child = ((x >> shift) & 1) + (((y >> shift) & 1) << 1);
        if (!node.children.has(child)) node.children.set(child, makeIndex());
        node = node.children.get(child)!;
      }
      node.coordinates.add(coordinate);
    }
    coordinates.add(coordinate);
    if (coordinate.generation !== this.generation) this.sample(coordinate);
    return [longitude, latitude, (coordinate.height ?? 0) + CLEARANCE];
  }

  private sample(coordinate: Coordinate): boolean {
    coordinate.generation = this.generation;
    const height = this.map.map.queryTerrainElevation(
      [coordinate.longitude, coordinate.latitude],
      { exaggerated: true },
    );
    if (height === null || !Number.isFinite(height)) {
      this.pending.add(coordinate);
      return false;
    }
    this.pending.delete(coordinate);
    if (coordinate.height === height) return false;
    coordinate.height = height;
    return true;
  }

  private registerRow(
    accessor: AccessorRegistration,
    row: number,
    coordinates: Set<Coordinate>,
  ) {
    const previous = accessor.rows.get(row);
    if (previous)
      for (const coordinate of previous) {
        if (coordinates.has(coordinate)) continue;
        const rows = coordinate.users.get(accessor)!;
        rows.delete(row);
        if (!rows.size) coordinate.users.delete(accessor);
        this.discardUnused(coordinate);
      }
    for (const coordinate of coordinates) {
      let rows = coordinate.users.get(accessor);
      if (!rows) coordinate.users.set(accessor, (rows = new Set()));
      rows.add(row);
    }
    if (coordinates.size) accessor.rows.set(row, coordinates);
    else accessor.rows.delete(row);
  }

  private release(accessor: AccessorRegistration) {
    accessor.active = false;
    const coordinates = new Set(
      [...accessor.rows.values()].flatMap((row) => [...row]),
    );
    for (const coordinate of coordinates) {
      coordinate.users.delete(accessor);
      this.discardUnused(coordinate);
    }
    accessor.rows.clear();
  }

  private discardUnused(coordinate: Coordinate) {
    if (
      coordinate.users.size ||
      this.coordinates.get(coordinate.key) !== coordinate
    )
      return;
    this.coordinates.delete(coordinate.key);
    this.pending.delete(coordinate);
    this.queue.delete(coordinate);
    const parents: Array<[TileIndex, number]> = [];
    let node = this.index;
    for (let shift = INDEX_ZOOM - 1; shift >= 0; shift--) {
      const child =
        ((coordinate.x >> shift) & 1) + (((coordinate.y >> shift) & 1) << 1);
      parents.push([node, child]);
      node = node.children.get(child)!;
    }
    node.coordinates.delete(coordinate);
    for (
      let i = parents.length - 1;
      i >= 0 && !node.children.size && !node.coordinates.size;
      i--
    ) {
      const [parent, child] = parents[i];
      parent.children.delete(child);
      node = parent;
    }
  }

  private onSourceData = (event: SourceEvent) => {
    if (
      !this.enabled ||
      this.destroyed ||
      !this.map.isAlive() ||
      event.sourceId !== this.source ||
      (event.sourceDataType !== undefined && event.sourceDataType !== "content")
    )
      return;
    const tile = event.coord?.canonical;
    if (tile) {
      let node: TileIndex | undefined = this.index;
      for (
        let level = 1;
        node && level <= Math.min(tile.z, INDEX_ZOOM);
        level++
      ) {
        const shift = tile.z - level;
        node = node.children.get(
          ((tile.x >> shift) & 1) + (((tile.y >> shift) & 1) << 1),
        );
      }
      if (node) this.enqueueNode(node);
    } else {
      for (const coordinate of this.pending) this.queue.add(coordinate);
    }
    this.schedule();
  };

  private enqueueNode(node: TileIndex) {
    for (const coordinate of node.coordinates) this.queue.add(coordinate);
    for (const child of node.children.values()) this.enqueueNode(child);
  }

  private schedule() {
    if (this.timer === null && this.queue.size)
      this.timer = setTimeout(this.flush, 0);
  }

  private flush = () => {
    this.timer = null;
    if (this.destroyed || !this.enabled || !this.map.isAlive()) {
      this.queue.clear();
      return;
    }
    const changed = new Map<AccessorRegistration, Set<number>>();
    let remaining = BATCH_SIZE;
    for (const coordinate of this.queue) {
      this.queue.delete(coordinate);
      if (
        this.coordinates.get(coordinate.key) === coordinate &&
        this.sample(coordinate)
      ) {
        for (const [accessor, rows] of coordinate.users) {
          let affected = changed.get(accessor);
          if (!affected) changed.set(accessor, (affected = new Set()));
          for (const row of rows) affected.add(row);
        }
      }
      if (--remaining === 0) break;
    }
    for (const [accessor, rows] of changed) {
      if (!accessor.active) continue;
      const registration = accessor.layer;
      const layer =
        registration.output.getCurrentLayer() ??
        registration.previous?.getCurrentLayer() ??
        registration.output;
      const manager = layer.getAttributeManager();
      if (!manager) continue;
      const ranges = rowRanges(rows);
      for (const range of ranges) manager.invalidate(accessor.name, range);
      if (accessor.name === "getPath")
        layer.setChangeFlags({ dataChanged: ranges });
      layer.setNeedsUpdate();
      layer.setNeedsRedraw();
    }
    this.schedule();
  };

  private cancelQueue() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.queue.clear();
  }
}

function tilePosition(longitude: number, latitude: number): [number, number] {
  const size = 2 ** INDEX_ZOOM;
  const x = ((longitude + 180) / 360) % 1;
  const radians =
    (Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI) / 180;
  const y = (1 - Math.log(Math.tan(Math.PI / 4 + radians / 2)) / Math.PI) / 2;
  return [
    Math.floor(((x + 1) % 1) * size),
    Math.max(0, Math.min(size - 1, Math.floor(y * size))),
  ];
}

function rowRanges(rows: Set<number>): RowRange[] {
  const ranges: RowRange[] = [];
  for (const row of [...rows].sort((a, b) => a - b)) {
    const previous = ranges[ranges.length - 1];
    if (previous?.endRow === row) previous.endRow++;
    else ranges.push({ startRow: row, endRow: row + 1 });
  }
  return ranges;
}
