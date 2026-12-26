import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { gridDisk, latLngToCell } from "h3-js";
import {
  DARK_LAMPS,
  buildAdjacency,
  distanceMeters,
  type Incident,
  type LatLng,
  type NavGraph,
} from "@sheapherd/core";
import { H3_RESOLUTION, type VigilanceGrid } from "../vigilance/grid.js";

/** Fréquentation estimée par type de voie (faute de comptages piétons ouverts à Marseille). */
const FOOTFALL: Record<string, number> = {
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
/** Distance maximale entre une caméra et le tronçon pour qu'elle compte. */
const CAMERA_RADIUS_M = 30;
const MAIN_STREETS = new Set(["primary", "secondary", "tertiary", "pedestrian"]);

interface StreetsFile {
  attribution: string;
  license: string;
  generatedAt: string;
  classes: string[];
  names: string[];
  nodes: number[];
  edges: [number, number, number, number, number, number, number[]][];
  cameras: [number, number][];
}

const dataDir = new URL("../../data/", import.meta.url);

/** Réseau piéton de Marseille (OpenStreetMap) prêt pour le calcul d'itinéraire. */
export class StreetNetwork {
  readonly graph: NavGraph;
  readonly attribution: string;
  private edgeCell: string[];
  private buckets = new Map<string, number[]>();

  static load(vigilance: VigilanceGrid, incidents: Incident[], file = "marseille-rues.json.gz"): StreetNetwork | null {
    const url = new URL(file, dataDir);
    if (!existsSync(url)) return null;
    const data = JSON.parse(gunzipSync(readFileSync(url)).toString("utf8")) as StreetsFile;
    return new StreetNetwork(data, vigilance, incidents);
  }

  private constructor(data: StreetsFile, private vigilance: VigilanceGrid, incidents: Incident[]) {
    this.attribution = data.attribution;
    const nodeCount = data.nodes.length / 2;
    const nodeLat = new Float64Array(nodeCount);
    const nodeLng = new Float64Array(nodeCount);
    for (let n = 0; n < nodeCount; n++) {
      nodeLat[n] = data.nodes[2 * n] / 1e5;
      nodeLng[n] = data.nodes[2 * n + 1] / 1e5;
      const key = bucketKey(nodeLat[n], nodeLng[n]);
      const list = this.buckets.get(key);
      if (list) list.push(n);
      else this.buckets.set(key, [n]);
    }

    // Caméras regroupées par cellule H3 fine (rés. 10, ~65 m).
    const cameraCells = new Map<string, number[]>();
    data.cameras.forEach(([la, ln], id) => {
      const c = latLngToCell(la / 1e5, ln / 1e5, 10);
      cameraCells.set(c, [...(cameraCells.get(c) ?? []), id]);
    });

    const m = data.edges.length;
    const g: NavGraph = {
      nodeLat,
      nodeLng,
      edgeFrom: new Int32Array(m),
      edgeTo: new Int32Array(m),
      edgeLength: new Float32Array(m),
      edgeFootfall: new Float32Array(m),
      edgeLit: new Uint8Array(m),
      edgeCameras: new Uint8Array(m),
      edgeCameraIds: new Array(m),
      edgeVigilanceDay: new Uint8Array(m),
      edgeVigilanceNight: new Uint8Array(m),
      edgeMainStreet: new Uint8Array(m),
      edgeName: new Int32Array(m),
      names: data.names,
      edgeGeometry: new Array(m),
      adjOffset: new Int32Array(0),
      adjEdge: new Int32Array(0),
    };
    this.edgeCell = new Array(m);
    data.edges.forEach(([a, b, len, cls, lit, name, mid], e) => {
      const highway = data.classes[cls];
      const geom: LatLng[] = [{ lat: nodeLat[a], lng: nodeLng[a] }];
      for (let i = 0; i < mid.length; i += 2) geom.push({ lat: mid[i] / 1e5, lng: mid[i + 1] / 1e5 });
      geom.push({ lat: nodeLat[b], lng: nodeLng[b] });
      const center = geom[Math.floor(geom.length / 2)];
      const cell = latLngToCell(center.lat, center.lng, H3_RESOLUTION);
      this.edgeCell[e] = cell;
      g.edgeFrom[e] = a;
      g.edgeTo[e] = b;
      g.edgeLength[e] = len;
      g.edgeFootfall[e] = FOOTFALL[highway] ?? 0.3;
      g.edgeMainStreet[e] = MAIN_STREETS.has(highway) ? 1 : 0;
      g.edgeName[e] = name;
      g.edgeGeometry[e] = geom;
      // Éclairage : la balise OSM si elle existe, sinon les lampadaires recensés dans la cellule.
      const lamps = vigilance.lampsAt(cell);
      g.edgeLit[e] = lit === 1 ? 1 : lit === 0 ? 0 : lamps == null ? 1 : lamps >= DARK_LAMPS ? 1 : 0;
      // Caméras à moins de 30 m d'un point du tronçon (candidates prises dans les cellules voisines).
      const candidates = new Set(
        geom.flatMap((p) => gridDisk(latLngToCell(p.lat, p.lng, 10), 1).flatMap((c) => cameraCells.get(c) ?? [])),
      );
      const cams = [...candidates].filter((id) => {
        const [la, ln] = data.cameras[id];
        const cam = { lat: la / 1e5, lng: ln / 1e5 };
        return geom.some((p) => distanceMeters(p, cam) <= CAMERA_RADIUS_M);
      });
      g.edgeCameras[e] = Math.min(255, cams.length);
      g.edgeCameraIds![e] = cams;
    });
    const adj = buildAdjacency(nodeCount, g.edgeFrom, g.edgeTo);
    g.adjOffset = adj.adjOffset;
    g.adjEdge = adj.adjEdge;
    this.graph = g;
    this.refreshVigilance(incidents);
  }

  /** Recalcule le niveau de vigilance de chaque tronçon (après de nouveaux signalements). */
  refreshVigilance(incidents: Incident[]) {
    const cells = new Set(this.edgeCell);
    const day = this.vigilance.levels(incidents, false, cells);
    const night = this.vigilance.levels(incidents, true, cells);
    this.edgeCell.forEach((cell, e) => {
      this.graph.edgeVigilanceDay[e] = day.get(cell) ?? 0;
      this.graph.edgeVigilanceNight[e] = night.get(cell) ?? 0;
    });
  }

  /** Sommet le plus proche, en cherchant dans les cases voisines (index spatial ~220 m). */
  nearest(p: LatLng): { node: number; distance: number } {
    const [bi, bj] = bucketIndex(p.lat, p.lng);
    let best = -1;
    let bestD = Infinity;
    for (let r = 1; r <= 6 && best < 0; r++) {
      for (let di = -r; di <= r; di++) {
        for (let dj = -r; dj <= r; dj++) {
          for (const n of this.buckets.get(`${bi + di}:${bj + dj}`) ?? []) {
            const d = distanceMeters(p, { lat: this.graph.nodeLat[n], lng: this.graph.nodeLng[n] });
            if (d < bestD) [best, bestD] = [n, d];
          }
        }
      }
    }
    return { node: best, distance: bestD };
  }
}

const BUCKET = 500; // 1/500 de degré ≈ 220 m en latitude
const bucketIndex = (lat: number, lng: number) => [Math.floor(lat * BUCKET), Math.floor(lng * BUCKET)];
const bucketKey = (lat: number, lng: number) => bucketIndex(lat, lng).join(":");
