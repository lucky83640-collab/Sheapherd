import { NO_DATA_LABEL, VIGILANCE_LABELS, type LatLng, type VigilanceLevel } from "@sheapherd/core";
import { boxOf, readGz, type BBox, type VigilanceCell } from "./grid.js";

/** Découpages des vues larges, du plus grand au plus petit. */
export const AREA_KINDS = ["departement", "intercommunalite", "commune"] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

/** [code, nom, contours (différences, 1e-4 degré), communes membres] */
export type ShapeRow = [string, string, number[][], string[]?];
export type ShapesFile = Record<AreaKind, ShapeRow[]>;

/** [niveau de jour, niveau de nuit, part de l'activité en zone élevée de jour, de nuit (%)] ; -1 = pas de données */
export type AreaLevels = [number, number, number, number];
/** [nom, latitude, longitude, niveau, poids] : ville qui contient des zones élevées. */
export type HotSpotRow = [string, number, number, 3 | 4, number];

export interface OverviewFile {
  levels: Record<AreaKind, Record<string, AreaLevels>>;
  /** Contours des arrondissements de Paris, Lyon et Marseille, qui remplacent la commune entière. */
  districts: ShapeRow[];
  hotSpots: { day: HotSpotRow[]; night: HotSpotRow[] };
}

export interface HotSpot {
  name: string;
  position: LatLng;
  level: 3 | 4;
  label: string;
}

interface Area {
  code: string;
  name: string;
  polygons: LatLng[][];
  boxes: BBox[];
  levels: AreaLevels;
}

export const MAX_HOT_SPOTS = 12;
const size = (b: BBox) => (b.north - b.south) * (b.east - b.west);
const overlaps = (a: BBox, b: BBox) => a.south <= b.north && a.north >= b.south && a.west <= b.east && a.east >= b.west;

export function decodeRing(deltas: number[]): LatLng[] {
  const out: LatLng[] = [];
  let lat = 0;
  let lng = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    lat += deltas[i];
    lng += deltas[i + 1];
    out.push({ lat: lat / 1e4, lng: lng / 1e4 });
  }
  return out;
}

/** Vues larges : départements, intercommunalités et communes, avec leurs niveaux précalculés. */
export class AreaLayer {
  private areas: Record<AreaKind, Area[]>;
  private hotSpots: OverviewFile["hotSpots"];

  constructor() {
    const shapes = readGz<ShapesFile>("france/formes.json.gz");
    const overview = readGz<OverviewFile>("france/apercu.json.gz");
    const cut = new Set(["75056", "69123", "13055"]);
    shapes.commune = [...shapes.commune.filter(([code]) => !cut.has(code)), ...overview.districts];
    const build = (kind: AreaKind): Area[] =>
      shapes[kind].map(([code, name, rings]) => {
        const polygons = rings.map(decodeRing);
        return {
          code,
          name,
          polygons,
          boxes: polygons.map((p) => boxOf([[p.flatMap((x) => [x.lat, x.lng])]])),
          levels: overview.levels[kind][code] ?? [-1, -1, 0, 0],
        };
      })
      // Les plus grandes d'abord : une commune enclavée dans une autre se dessine par-dessus et reste touchable.
      .sort((a, b) => size(b.boxes[0]) - size(a.boxes[0]));
    this.areas = { departement: build("departement"), intercommunalite: build("intercommunalite"), commune: build("commune") };
    this.hotSpots = overview.hotSpots;
  }

  /** Un élément par morceau visible (une île et le continent sont deux morceaux du même département). */
  query(kind: AreaKind, bbox: BBox, night: boolean): VigilanceCell[] {
    const out: VigilanceCell[] = [];
    for (const area of this.areas[kind]) {
      const level = area.levels[night ? 1 : 0];
      const highShare = area.levels[night ? 3 : 2];
      const known = level >= 0;
      area.polygons.forEach((polygon, i) => {
        if (!overlaps(area.boxes[i], bbox)) return;
        out.push({
          h3: `${kind}-${area.code}-${i}`,
          polygon,
          level: known ? (level as VigilanceLevel) : null,
          label: known ? VIGILANCE_LABELS[level as VigilanceLevel] : NO_DATA_LABEL,
          value: null,
          area: area.name,
          quartier: null,
          highShare: known ? highShare : null,
          factors: [
            { label: known ? `Moyenne : ${AREA_NOTE[kind]}` : "Trop peu de chiffres officiels publiés ici", effect: 1 },
          ],
        });
      });
    }
    return out;
  }

  /** Villes du rectangle qui ont le plus d'activité en zone élevée : la moyenne ne doit pas les cacher. */
  hot(bbox: BBox, night: boolean): (HotSpot & { weight: number })[] {
    const out: (HotSpot & { weight: number })[] = [];
    for (const [name, lat, lng, level, weight] of this.hotSpots[night ? "night" : "day"]) {
      if (lat < bbox.south || lat > bbox.north || lng < bbox.west || lng > bbox.east) continue;
      out.push({ name, position: { lat, lng }, level, label: VIGILANCE_LABELS[level], weight });
      if (out.length === MAX_HOT_SPOTS) break;
    }
    return out;
  }
}

const AREA_NOTE: Record<AreaKind, string> = {
  departement: "les différences entre villes et campagne n'apparaissent qu'en zoomant",
  intercommunalite: "les différences entre communes n'apparaissent qu'en zoomant",
  commune: "les différences entre quartiers n'apparaissent qu'en zoomant",
};
