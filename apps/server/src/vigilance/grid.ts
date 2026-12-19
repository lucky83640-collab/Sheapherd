import { readFileSync, existsSync } from "node:fs";
import { cellToBoundary, cellToLatLng, latLngToCell, polygonToCells } from "h3-js";
import {
  cellVigilance,
  pointInPolygon,
  type AreaPrior,
  type CellVigilance,
  type Incident,
  type LatLng,
} from "@sheapherd/core";

/** Résolution H3 : 9 ≈ cellules de 0,1 km² (~170 m de côté). */
export const H3_RESOLUTION = 9;

interface CityFile {
  city: string;
  demo: boolean;
  note: string;
  source: { label: string; url: string };
  areas: AreaPrior[];
}

interface QuartiersFile {
  source: string;
  url: string;
  quartiers: { code: string; name: string; area: string; polygons: [number, number][][][] }[];
}

interface Quartier {
  name: string;
  area: string;
  /** Polygones : contour extérieur puis trous éventuels. */
  polygons: LatLng[][][];
  bbox: { south: number; west: number; north: number; east: number };
}

export interface Source {
  label: string;
  url?: string;
  demo: boolean;
}

export interface VigilanceCell extends CellVigilance {
  h3: string;
  polygon: LatLng[];
  /** Arrondissement de la cellule (par son centre). */
  area: string | null;
  /** Quartier historique de la cellule. */
  quartier: string | null;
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
  private cells = new Map<string, { area: AreaPrior | undefined; quartier: string; polygon: LatLng[]; center: LatLng }>();
  private lamps: LampsFile | null;
  private referenceRate: number;

  constructor(
    cityFile = "marseille.json",
    lampsFile = "marseille-eclairage.json",
    quartiersFile = "marseille-quartiers.json",
  ) {
    this.city = JSON.parse(readFileSync(new URL(cityFile, dataDir), "utf8")) as CityFile;
    const quartiersData = JSON.parse(readFileSync(new URL(quartiersFile, dataDir), "utf8")) as QuartiersFile;
    const quartiers = quartiersData.quartiers.map(toQuartier);
    this.referenceRate = median(this.city.areas.map((a) => a.rate));
    this.lamps = loadLamps(new URL(lampsFile, dataDir));

    this.sources = [
      { label: this.city.source.label, url: this.city.source.url, demo: this.city.demo },
      this.lamps
        ? { label: "Ville de Marseille, éclairage public 2023 (Licence Ouverte)", url: this.lamps.url, demo: false }
        : { label: "Éclairage public : pas encore importé", demo: true },
      { label: quartiersData.source, url: quartiersData.url, demo: false },
      { label: "Signalements Sheapherd (au moins 3 personnes distinctes par cellule)", demo: false },
    ];

    const areas = new Map(this.city.areas.map((a) => [a.code, a]));
    const extent = mergeBoxes(quartiers.map((q) => q.bbox));
    const extentRing = [
      [extent.south, extent.west],
      [extent.north, extent.west],
      [extent.north, extent.east],
      [extent.south, extent.east],
    ];
    for (const h3 of polygonToCells(extentRing, H3_RESOLUTION)) {
      const [lat, lng] = cellToLatLng(h3);
      const center = { lat, lng };
      // Garde la cellule seulement si son centre est dans un quartier de la ville (exclut la mer et les communes voisines).
      const quartier = quartiers.find((q) => inBox(center, q.bbox) && inQuartier(center, q));
      if (!quartier) continue;
      const polygon = cellToBoundary(h3).map(([la, ln]) => ({ lat: la, lng: ln }));
      this.cells.set(h3, { area: areas.get(quartier.area), quartier: quartier.name, polygon, center });
    }
  }

  get size() {
    return this.cells.size;
  }

  /** Niveau de vigilance de chaque cellule (pour le calcul d'itinéraire). */
  levels(incidents: Incident[], night: boolean): Map<string, number> {
    const { cells } = this.query({ south: -90, west: -180, north: 90, east: 180 }, incidents, night, Infinity);
    return new Map(cells.map((c) => [c.h3, c.level]));
  }

  /** Nombre de points lumineux de la cellule, ou null si l'éclairage n'est pas importé. */
  lampsAt(h3: string): number | null {
    return this.lamps ? this.lamps.counts[h3] ?? 0 : null;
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
      result.push({ ...v, h3, polygon: cell.polygon, area: cell.area?.name ?? null, quartier: cell.quartier });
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

function toQuartier(q: QuartiersFile["quartiers"][number]): Quartier {
  const polygons = q.polygons.map((rings) => rings.map((ring) => ring.map(([lat, lng]) => ({ lat, lng }))));
  const points = polygons.flatMap((rings) => rings[0]);
  const bbox = {
    south: Math.min(...points.map((p) => p.lat)),
    north: Math.max(...points.map((p) => p.lat)),
    west: Math.min(...points.map((p) => p.lng)),
    east: Math.max(...points.map((p) => p.lng)),
  };
  return { name: q.name, area: q.area, polygons, bbox };
}

function inQuartier(p: LatLng, q: Quartier) {
  return q.polygons.some(([outer, ...holes]) => pointInPolygon(p, outer) && !holes.some((h) => pointInPolygon(p, h)));
}

const inBox = (p: LatLng, b: Quartier["bbox"]) => p.lat >= b.south && p.lat <= b.north && p.lng >= b.west && p.lng <= b.east;

function mergeBoxes(boxes: Quartier["bbox"][]) {
  return {
    south: Math.min(...boxes.map((b) => b.south)),
    north: Math.max(...boxes.map((b) => b.north)),
    west: Math.min(...boxes.map((b) => b.west)),
    east: Math.max(...boxes.map((b) => b.east)),
  };
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
