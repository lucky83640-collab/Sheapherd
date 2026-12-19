import { readFileSync, existsSync } from "node:fs";
import { cellToBoundary, cellToLatLng, latLngToCell, polygonToCells } from "h3-js";
import {
  cellVigilance,
  distanceMeters,
  type AreaPrior,
  type CellVigilance,
  type Incident,
  type LatLng,
} from "@sheapherd/core";

/** Résolution H3 : 9 ≈ cellules de 0,1 km² (~170 m de côté). */
export const H3_RESOLUTION = 9;
/** Au-delà, une cellule est jugée hors de la ville (mer, communes voisines). */
const MAX_DISTANCE_FROM_CENTER_M = 3200;

interface CityFile {
  city: string;
  demo: boolean;
  note: string;
  source: { label: string; url: string };
  areas: (AreaPrior & { center: [number, number] })[];
}

export interface Source {
  label: string;
  url?: string;
  demo: boolean;
}

export interface VigilanceCell extends CellVigilance {
  h3: string;
  polygon: LatLng[];
  area: string | null;
}

const dataDir = new URL("../../data/", import.meta.url);

/**
 * Grille de vigilance d'une ville. Les cellules et leur arrondissement sont calculés
 * une seule fois au démarrage ; le score est recalculé à chaque requête (jour/nuit,
 * nouveaux signalements).
 */
export class VigilanceGrid {
  readonly city: CityFile;
  readonly sources: Source[];
  private cells = new Map<string, { area: CityFile["areas"][number] | undefined; polygon: LatLng[]; center: LatLng }>();
  private lamps: LampsFile | null;
  private referenceRate: number;

  constructor(cityFile = "marseille.json", lampsFile = "marseille-eclairage.json") {
    this.city = JSON.parse(readFileSync(new URL(cityFile, dataDir), "utf8")) as CityFile;
    this.referenceRate = median(this.city.areas.map((a) => a.rate));
    this.lamps = loadLamps(new URL(lampsFile, dataDir));

    this.sources = [
      { label: this.city.source.label, url: this.city.source.url, demo: this.city.demo },
      this.lamps
        ? { label: "Ville de Marseille, éclairage public 2023 (Licence Ouverte)", url: this.lamps.url, demo: false }
        : { label: "Éclairage public : pas encore importé", demo: true },
      { label: "Signalements Sheapherd (au moins 3 personnes distinctes par cellule)", demo: false },
    ];

    for (const h3 of polygonToCells(boundingBox(this.city.areas.map((a) => a.center)), H3_RESOLUTION)) {
      const [lat, lng] = cellToLatLng(h3);
      const center = { lat, lng };
      // Arrondissement le plus proche (approximation tant que les contours officiels ne sont pas importés).
      let best: CityFile["areas"][number] | undefined;
      let bestDist = Infinity;
      for (const a of this.city.areas) {
        const d = distanceMeters(center, { lat: a.center[0], lng: a.center[1] });
        if (d < bestDist) [best, bestDist] = [a, d];
      }
      if (bestDist > MAX_DISTANCE_FROM_CENTER_M) continue;
      const polygon = cellToBoundary(h3).map(([la, ln]) => ({ lat: la, lng: ln }));
      this.cells.set(h3, { area: best, polygon, center });
    }
  }

  get size() {
    return this.cells.size;
  }

  /** Cellules dont le centre est dans le rectangle demandé, au plus `limit`. */
  query(
    bbox: { south: number; west: number; north: number; east: number },
    incidents: Incident[],
    night: boolean,
    limit = 1500,
  ): { cells: VigilanceCell[]; truncated: boolean } {
    const byCell = groupIncidents(incidents);
    const expected = incidents.length / Math.max(this.cells.size, 1);
    const result: VigilanceCell[] = [];
    let truncated = false;
    for (const [h3, cell] of this.cells) {
      const { lat, lng } = cell.center;
      if (lat < bbox.south || lat > bbox.north || lng < bbox.west || lng > bbox.east) continue;
      if (result.length >= limit) {
        truncated = true;
        break;
      }
      const v = cellVigilance(
        { prior: cell.area, lamps: this.lamps ? this.lamps.counts[h3] ?? 0 : null, incidents: byCell.get(h3) ?? [] },
        { referenceRate: this.referenceRate, expectedReportsPerCell: expected },
        night,
      );
      result.push({ ...v, h3, polygon: cell.polygon, area: cell.area?.name ?? null });
    }
    return { cells: result, truncated };
  }
}

function groupIncidents(incidents: Incident[]) {
  const map = new Map<string, Incident[]>();
  for (const i of incidents) {
    const h3 = latLngToCell(i.position.lat, i.position.lng, H3_RESOLUTION);
    map.set(h3, [...(map.get(h3) ?? []), i]);
  }
  return map;
}

interface LampsFile {
  source: string;
  url: string;
  resolution: number;
  counts: Record<string, number>;
}

/** Fichier optionnel produit par scripts/import-eclairage.mjs : points lumineux par cellule H3. */
function loadLamps(url: URL): LampsFile | null {
  if (!existsSync(url)) return null;
  const file = JSON.parse(readFileSync(url, "utf8")) as LampsFile;
  if (file.resolution !== H3_RESOLUTION) throw new Error(`${url} : résolution H3 ${file.resolution}, attendu ${H3_RESOLUTION}`);
  return file;
}

function boundingBox(points: [number, number][], marginDeg = 0.03): number[][] {
  const lats = points.map((p) => p[0]);
  const lngs = points.map((p) => p[1]);
  const [s, n] = [Math.min(...lats) - marginDeg, Math.max(...lats) + marginDeg];
  const [w, e] = [Math.min(...lngs) - marginDeg, Math.max(...lngs) + marginDeg];
  return [
    [s, w],
    [n, w],
    [n, e],
    [s, e],
  ];
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
