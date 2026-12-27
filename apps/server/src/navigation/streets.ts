import { fileURLToPath } from "node:url";
import {
  DARK_LAMPS,
  LIT_NO,
  LIT_UNKNOWN,
  LIT_YES,
  VIGILANCE_UNKNOWN,
  buildAdjacency,
  distanceMeters,
  edgeOpen,
  planRoutes,
  snapToEdge,
  type EdgeSnap,
  type Incident,
  type LatLng,
  type NavGraph,
  type PlannedRoute,
} from "@sheapherd/core";
import type { VigilanceGrid } from "../vigilance/grid.js";
import { TileFile, type StreetTile } from "./tiles.js";

/** Fréquentation estimée par type de voie (faute de comptages piétons ouverts). */
const FOOTFALL: Record<string, number> = {
  trunk: 0.5,
  primary: 0.85,
  secondary: 0.8,
  tertiary: 0.7,
  pedestrian: 0.9,
  residential: 0.5,
  living_street: 0.5,
  unclassified: 0.4,
  service: 0.25,
  footway: 0.35,
  cycleway: 0.3,
  steps: 0.25,
  path: 0.15,
  track: 0.1,
};
const MAIN_STREETS = new Set(["primary", "secondary", "tertiary", "pedestrian"]);

/** Distance maximale entre le point demandé et la rue la plus proche. */
export const MAX_SNAP_METERS = 300;
/** Au-delà, on ne propose pas de marcher. */
export const MAX_WALK_METERS = 20_000;
/** Marge autour du trajet direct : largeur de départ, et largeur au-delà de laquelle on n'insiste plus. */
const MIN_MARGIN_M = 1_000;
const MAX_MARGIN_M = 12_000;
/** Tronçons gardés en mémoire (environ 100 octets chacun), et nombre de zones assemblées. */
const MAX_CACHED_EDGES = Number(process.env.RUES_MAX_TRONCONS ?? 1_500_000);
const MAX_REGIONS = 3;

export type PlanError = "depart_hors_zone" | "arrivee_hors_zone" | "trop_loin" | "aucun_trajet";
export type PlanResult = { routes: PlannedRoute[]; graph: NavGraph } | { error: PlanError };

interface LoadedTile extends StreetTile {
  lit: Uint8Array;
  day: Uint8Array;
  night: Uint8Array;
  version: number;
}

const bundledDir = fileURLToPath(new URL("../../data/rues/", import.meta.url));

/**
 * Réseau piéton de France (OpenStreetMap), lu par tuiles à la demande : un trajet ne charge que les tuiles
 * autour de lui. Les données complètes sont dans RUES_DIR ; sinon le serveur n'a que Marseille (data/rues).
 */
export class StreetNetwork {
  private tiles = new Map<string, LoadedTile>();
  private regions = new Map<string, NavGraph>();
  private incidents: Incident[] = [];
  private version = 0;

  static load(vigilance: VigilanceGrid, incidents: Incident[], dir = process.env.RUES_DIR || bundledDir): StreetNetwork | null {
    const file = TileFile.open(dir);
    if (!file && process.env.RUES_DIR) throw new Error(`RUES_DIR=${dir} : rues.json ou rues.bin manquant`);
    return file && new StreetNetwork(file, vigilance, incidents);
  }

  private constructor(private file: TileFile, private vigilance: VigilanceGrid, incidents: Incident[]) {
    this.incidents = incidents;
  }

  get attribution() {
    return this.file.index.attribution;
  }

  /** Date des données OpenStreetMap. */
  get osmDate() {
    return this.file.index.osmDate;
  }

  /** Territoire couvert, par exemple « la France ». */
  get zone() {
    return this.file.index.zone;
  }

  /** À appeler après de nouveaux signalements : les niveaux de vigilance seront recalculés à la demande. */
  refreshVigilance(incidents: Incident[]) {
    this.incidents = incidents;
    this.version++;
    this.regions.clear();
  }

  /** Trajets à pied entre deux points, ou la raison pour laquelle on n'en propose pas. */
  plan(from: LatLng, to: LatLng, night: boolean): PlanResult {
    const direct = distanceMeters(from, to);
    if (direct > MAX_WALK_METERS) return { error: "trop_loin" };
    let previous = "";
    let result: PlanResult = { error: "aucun_trajet" };
    for (let margin = Math.max(MIN_MARGIN_M, direct * 0.3); ; margin *= 2) {
      const keys = this.tilesAround(from, to, margin);
      const id = keys.join(" ");
      if (id !== previous) {
        previous = id;
        const graph = this.region(keys);
        const a = this.nearestEdge(graph, from, night);
        if (!a || a.distance > MAX_SNAP_METERS) return { error: "depart_hors_zone" };
        const b = this.nearestEdge(graph, to, night);
        if (!b || b.distance > MAX_SNAP_METERS) return { error: "arrivee_hors_zone" };
        let routes = planRoutes(graph, from, to, night, (_g, p) => (p === from ? a : b));
        if (routes.length === 0) {
          // La rue la plus proche est coupée du reste (allée d'un parc fermé, cour) : on part de la plus proche qui est reliée.
          const connected = mainNetwork(graph, night);
          const a2 = this.nearestEdge(graph, from, night, connected);
          const b2 = this.nearestEdge(graph, to, night, connected);
          if (a2 && b2 && Math.max(a2.distance, b2.distance) <= MAX_SNAP_METERS) {
            routes = planRoutes(graph, from, to, night, (_g, p) => (p === from ? a2 : b2));
          }
        }
        result = routes.length > 0 ? { routes, graph } : { error: "aucun_trajet" };
      }
      // Un chemin qui sortirait de la zone chargée mesure au moins `outside` : si le plus rapide est plus court,
      // aucune rue non chargée ne peut faire mieux.
      const outside = 2 * Math.hypot(direct / 2, margin);
      if ("routes" in result && result.routes[0].lengthMeters <= outside) return result;
      if (margin >= MAX_MARGIN_M) return result;
    }
  }

  /** Tuiles présentes à moins de `margin` mètres du segment direct. */
  private tilesAround(from: LatLng, to: LatLng, margin: number): string[] {
    const deg = this.file.index.tileDegrees;
    const kx = 111_320 * Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
    const ky = 111_195;
    const [mx, my] = [margin / kx, margin / ky];
    const keys: string[] = [];
    const [bx, by] = [(to.lng - from.lng) * kx, (to.lat - from.lat) * ky];
    const half = Math.hypot(deg * kx, deg * ky) / 2;
    for (let y = Math.floor((Math.min(from.lat, to.lat) - my) / deg); y <= Math.floor((Math.max(from.lat, to.lat) + my) / deg); y++) {
      for (let x = Math.floor((Math.min(from.lng, to.lng) - mx) / deg); x <= Math.floor((Math.max(from.lng, to.lng) + mx) / deg); x++) {
        if (!this.file.has(`${y}_${x}`)) continue;
        // Distance du centre de la tuile au segment, moins sa demi-diagonale.
        const px = ((x + 0.5) * deg - from.lng) * kx;
        const py = ((y + 0.5) * deg - from.lat) * ky;
        const d2 = bx * bx + by * by;
        const t = d2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by) / d2)) : 0;
        if (Math.hypot(px - bx * t, py - by * t) <= margin + half) keys.push(`${y}_${x}`);
      }
    }
    return keys;
  }

  /**
   * Lampadaires et caméras connus le long d'un trajet, pour les montrer sur la carte.
   * Mêmes distances que pour le calcul : 30 m de part et d'autre.
   */
  landmarks(route: PlannedRoute, graph: NavGraph): { lamps: LatLng[]; cameras: LatLng[] } {
    const deg = this.file.index.tileDegrees;
    const line = route.positions;
    const ky = 111_195;
    const kx = 111_320 * Math.cos((line[0].lat * Math.PI) / 180);
    // Segments du trajet rangés par case de 60 m : un point n'est comparé qu'aux segments voisins.
    const size = 60;
    const cells = new Map<string, number[]>();
    const xy = line.map((p) => [(p.lng - line[0].lng) * kx, (p.lat - line[0].lat) * ky]);
    for (let i = 1; i < xy.length; i++) {
      const [[ax, ay], [bx, by]] = [xy[i - 1], xy[i]];
      for (let y = Math.floor((Math.min(ay, by) - 30) / size); y <= Math.floor((Math.max(ay, by) + 30) / size); y++) {
        for (let x = Math.floor((Math.min(ax, bx) - 30) / size); x <= Math.floor((Math.max(ax, bx) + 30) / size); x++) {
          const k = `${y}_${x}`;
          const l = cells.get(k);
          if (l) l.push(i);
          else cells.set(k, [i]);
        }
      }
    }
    const near = (lat: number, lng: number) => {
      const px = (lng - line[0].lng) * kx;
      const py = (lat - line[0].lat) * ky;
      return (cells.get(`${Math.floor(py / size)}_${Math.floor(px / size)}`) ?? []).some((i) => {
        const [[ax, ay], [bx, by]] = [xy[i - 1], xy[i]];
        const [dx, dy] = [bx - ax, by - ay];
        const d2 = dx * dx + dy * dy;
        const t = d2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / d2)) : 0;
        return Math.hypot(px - ax - dx * t, py - ay - dy * t) <= 30;
      });
    };
    const ids = new Set(route.parts.flatMap((p) => graph.edgeCameraIds?.get(p.edge) ?? []));
    const lamps: LatLng[] = [];
    const cameras: LatLng[] = [];
    const lats = line.map((p) => p.lat);
    const lngs = line.map((p) => p.lng);
    const pad = 0.0005;
    for (let y = Math.floor((Math.min(...lats) - pad) / deg); y <= Math.floor((Math.max(...lats) + pad) / deg); y++) {
      for (let x = Math.floor((Math.min(...lngs) - pad) / deg); x <= Math.floor((Math.max(...lngs) + pad) / deg); x++) {
        if (!this.file.has(`${y}_${x}`)) continue;
        const t = this.tile(`${y}_${x}`);
        for (let i = 0; i < t.lampPoints.length; i += 2) {
          const lat = t.lampPoints[i] / 1e5;
          const lng = t.lampPoints[i + 1] / 1e5;
          if (near(lat, lng)) lamps.push({ lat, lng });
        }
        for (const [id, [lat, lng]] of t.cameraPoints) {
          if (ids.delete(id)) cameras.push({ lat: lat / 1e5, lng: lng / 1e5 });
        }
      }
    }
    return { lamps, cameras };
  }

  private tile(key: string): LoadedTile {
    let t = this.tiles.get(key);
    if (t) this.tiles.delete(key);
    else {
      const raw = this.file.read(key);
      t = { ...raw, lit: this.lighting(raw), day: new Uint8Array(raw.edgeCount), night: new Uint8Array(raw.edgeCount), version: -1 };
    }
    // La plus récente en dernier ; la mémoire est libérée dans `trim`.
    this.tiles.set(key, t);
    if (t.version !== this.version) {
      const day = this.vigilance.levels(this.incidents, false, t.cells);
      const night = this.vigilance.levels(this.incidents, true, t.cells);
      for (let e = 0; e < t.edgeCount; e++) {
        const cell = t.cells[t.edgeCell[e]];
        t.day[e] = day.get(cell) ?? VIGILANCE_UNKNOWN;
        t.night[e] = night.get(cell) ?? VIGILANCE_UNKNOWN;
      }
      t.version = this.version;
    }
    return t;
  }

  /** Éclairage : OpenStreetMap, sinon l'inventaire de la ville. Jamais « éclairé » là où la commune éteint la nuit. */
  private lighting(t: StreetTile): Uint8Array {
    const lamps = t.cells.map((c) => this.vigilance.lampsAt(c));
    const off = t.cells.map((c) => this.vigilance.lightsOffAt(c));
    return Uint8Array.from(t.edgeFlags, (f, e) => {
      const c = t.edgeCell[e];
      let lit = f & 3;
      const n = lamps[c];
      if (lit === LIT_UNKNOWN && n != null) lit = n >= DARK_LAMPS ? LIT_YES : LIT_NO;
      return lit === LIT_YES && off[c] ? LIT_UNKNOWN : lit;
    });
  }

  private trim(keep: number) {
    let total = 0;
    for (const t of this.tiles.values()) total += t.edgeCount;
    for (const [key, t] of this.tiles) {
      if (total <= MAX_CACHED_EDGES || this.tiles.size <= keep) break;
      this.tiles.delete(key);
      total -= t.edgeCount;
    }
  }

  /** Assemble plusieurs tuiles en un seul graphe. */
  private region(keys: string[]): NavGraph {
    const id = keys.join(" ");
    const cached = this.regions.get(id);
    if (cached) {
      this.regions.delete(id);
      this.regions.set(id, cached);
      return cached;
    }
    const tiles = keys.map((k) => this.tile(k));
    this.trim(keys.length);
    const m = tiles.reduce((s, t) => s + t.edgeCount, 0);
    const maxNodes = tiles.reduce((s, t) => s + t.nodeCount, 0);
    const nodeLat = new Float64Array(maxNodes);
    const nodeLng = new Float64Array(maxNodes);
    const g = {
      edgeFrom: new Int32Array(m),
      edgeTo: new Int32Array(m),
      edgeLength: new Float32Array(m),
      edgeFootfall: new Float32Array(m),
      edgeLit: new Uint8Array(m),
      edgeCameras: new Uint8Array(m),
      edgeCameraIds: new Map<number, number[]>(),
      edgeFlags: new Uint8Array(m),
      edgeVigilanceDay: new Uint8Array(m),
      edgeVigilanceNight: new Uint8Array(m),
      edgeMainStreet: new Uint8Array(m),
      edgeName: new Int32Array(m),
      names: [] as string[],
      geomCoords: new Int32Array(tiles.reduce((s, t) => s + t.geomCoords.length, 0)),
      geomOffset: new Int32Array(m + 1),
    };
    const footfall = this.file.index.classes.map((c) => FOOTFALL[c] ?? 0.3);
    const mainStreet = this.file.index.classes.map((c) => (MAIN_STREETS.has(c) ? 1 : 0));
    const national = new Map<number, number>();
    let nodes = 0;
    let base = 0;
    let coords = 0;
    for (const t of tiles) {
      const local = new Int32Array(t.nodeCount).fill(-1);
      for (let i = 0; i < t.shared.length; i += 2) {
        const known = national.get(t.shared[i + 1]);
        if (known !== undefined) local[t.shared[i]] = known;
      }
      for (let n = 0; n < t.nodeCount; n++) {
        if (local[n] >= 0) continue;
        nodeLat[nodes] = t.nodes[2 * n] / 1e5;
        nodeLng[nodes] = t.nodes[2 * n + 1] / 1e5;
        local[n] = nodes++;
      }
      for (let i = 0; i < t.shared.length; i += 2) national.set(t.shared[i + 1], local[t.shared[i]]);
      const names = g.names.length;
      for (const n of t.names) g.names.push(n);
      for (let e = 0; e < t.edgeCount; e++) {
        const o = base + e;
        g.edgeFrom[o] = local[t.edgeFrom[e]];
        g.edgeTo[o] = local[t.edgeTo[e]];
        g.edgeFootfall[o] = footfall[t.edgeClass[e]];
        g.edgeMainStreet[o] = mainStreet[t.edgeClass[e]];
        g.edgeName[o] = t.edgeName[e] < 0 ? -1 : names + t.edgeName[e];
        g.geomOffset[o + 1] = coords + t.geomOffset[e + 1];
      }
      g.edgeLength.set(t.edgeLength, base);
      g.edgeFlags.set(t.edgeFlags, base);
      g.edgeLit.set(t.lit, base);
      g.edgeVigilanceDay.set(t.day, base);
      g.edgeVigilanceNight.set(t.night, base);
      g.geomCoords.set(t.geomCoords, coords);
      for (const [e, ids] of t.cameras) {
        g.edgeCameraIds.set(base + e, ids);
        g.edgeCameras[base + e] = Math.min(255, ids.length);
      }
      base += t.edgeCount;
      coords += t.geomCoords.length;
    }
    const graph: NavGraph = {
      ...g,
      nodeLat: nodeLat.subarray(0, nodes),
      nodeLng: nodeLng.subarray(0, nodes),
      ...buildAdjacency(nodes, g.edgeFrom, g.edgeTo),
    };
    this.regions.set(id, graph);
    if (this.regions.size > MAX_REGIONS) this.regions.delete(this.regions.keys().next().value!);
    return graph;
  }

  /** Rue ouverte la plus proche. Un tronçon plus loin que sa longueur du point ne peut pas être meilleur : on l'écarte sans le projeter. */
  private nearestEdge(g: NavGraph, p: LatLng, night: boolean, allowed?: Uint8Array): EdgeSnap | null {
    const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180);
    let best: EdgeSnap | null = null;
    let limit = MAX_SNAP_METERS * 1.05;
    for (let e = 0; e < g.edgeFrom.length; e++) {
      const a = g.edgeFrom[e];
      const reach = limit + g.edgeLength[e];
      const dy = (g.nodeLat[a] - p.lat) * 111_195;
      if (dy > reach || dy < -reach) continue;
      const dx = (g.nodeLng[a] - p.lng) * kx;
      if (dx * dx + dy * dy > reach * reach || !edgeOpen(g, e, night) || (allowed && !allowed[e])) continue;
      const snap = snapToEdge(g, e, p);
      if (!best || snap.distance < best.distance) {
        best = snap;
        limit = Math.min(limit, snap.distance * 1.01 + 1);
      }
    }
    return best;
  }
}

/** Marque les tronçons du plus grand réseau d'un seul tenant, à cette heure. */
function mainNetwork(g: NavGraph, night: boolean): Uint8Array {
  const parent = Int32Array.from({ length: g.nodeLat.length }, (_, i) => i);
  const find = (x: number) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const m = g.edgeFrom.length;
  for (let e = 0; e < m; e++) if (edgeOpen(g, e, night)) parent[find(g.edgeFrom[e])] = find(g.edgeTo[e]);
  const meters = new Map<number, number>();
  let main = -1;
  for (let e = 0; e < m; e++) {
    if (!edgeOpen(g, e, night)) continue;
    const c = find(g.edgeFrom[e]);
    meters.set(c, (meters.get(c) ?? 0) + g.edgeLength[e]);
    if (main < 0 || meters.get(c)! > meters.get(main)!) main = c;
  }
  return Uint8Array.from({ length: m }, (_, e) => (edgeOpen(g, e, night) && find(g.edgeFrom[e]) === main ? 1 : 0));
}
