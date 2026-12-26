import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { cellToBoundary, cellToChildren, cellToLatLng, getHexagonAreaAvg, latLngToCell, polygonToCells } from "h3-js";
import {
  NO_DATA_LABEL,
  VIGILANCE_LABELS,
  averagePlaceEffect,
  cellVigilance,
  valueToLevel,
  type AreaPrior,
  type CellVigilance,
  type Incident,
  type LatLng,
  type Place,
  type VigilanceLevel,
} from "@sheapherd/core";

/** Résolution H3 la plus fine : 9 ≈ cellules de 0,1 km² (~170 m de côté). */
export const H3_RESOLUTION = 9;
/** Résolutions précalculées pour les vues larges (data/france/apercu.json.gz). La 8 est calculée à la demande. */
export const OVERVIEW_RESOLUTIONS = [7, 6, 5, 4] as const;
/** Nombre de cellules visé par écran : au-delà, on passe à une grille plus large. */
const CELLS_PER_VIEW = 700;
/** Départements gardés en mémoire (chacun pèse quelques Mo une fois décodé). */
const MAX_LOADED = 12;

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface Source {
  label: string;
  url?: string;
  demo: boolean;
}

export interface VigilanceCell extends CellVigilance {
  h3: string;
  polygon: LatLng[];
  /** Commune ou arrondissement de la cellule (par son centre). */
  area: string | null;
  /** Quartier historique de la cellule (Marseille seulement). */
  quartier: string | null;
}

/** [code, nom, indice, indicateurs publiés, éclairage éteint la nuit, polygones (différences, 1e-4 degré)] */
type CommuneRow = [string, string, number | null, number, 0 | 1 | null, number[][][]];

interface DepartmentFile {
  code: string;
  name: string;
  bbox: [number, number, number, number];
  communes: CommuneRow[];
  /** [cellule, établissements, commerces, bars, arrêts, gare] */
  cells: [string, number, number, number, number, 0 | 1][];
  districts: {
    commune: string;
    areas: [string, string, number | null, number][];
    cells: Record<string, string>;
  } | null;
}

interface Shape {
  /** Par polygone : contour extérieur puis trous, en [lat, lng, lat, lng…]. */
  polygons: number[][][];
  box: BBox;
}

interface Area extends AreaPrior {
  rate: number | null;
  lightsOff: boolean | null;
  averagePlace: number;
  /** Cellules avec de l'activité. */
  cellCount: number;
}

interface Located {
  area: Area;
  quartier: string | null;
}

const NOWHERE: Place = { establishments: 0, shops: 0, bars: 0, stops: 0, station: false };
const dataDir = new URL("../../data/", import.meta.url);
const readGz = <T>(name: string) => JSON.parse(gunzipSync(readFileSync(new URL(name, dataDir))).toString("utf8")) as T;
const readJson = <T>(name: string) => JSON.parse(readFileSync(new URL(name, dataDir), "utf8")) as T;

const SSMSI_URL =
  "https://www.data.gouv.fr/datasets/bases-statistiques-communale-departementale-et-regionale-de-la-delinquance-enregistree-par-la-police-et-la-gendarmerie-nationales";

const NATIONAL_SOURCES: Source[] = [
  { label: "SSMSI, délinquance enregistrée 2023-2025 par commune ou arrondissement", url: SSMSI_URL, demo: false },
  {
    label: "Insee, Sirene : commerces, bars et activité (décembre 2026)",
    url: "https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret",
    demo: false,
  },
  { label: "Arrêts de transport en France", url: "https://www.data.gouv.fr/datasets/arrets-de-transport-en-france", demo: false },
  {
    label: "Cerema, extinction nocturne de l'éclairage par commune (2026)",
    url: "https://www.data.gouv.fr/datasets/cartographie-nationale-des-pratiques-declairage-nocturne",
    demo: false,
  },
  {
    label: "IGN, contours des communes 2026",
    url: "https://www.data.gouv.fr/datasets/admin-express-cog-simplifiee-metropole-drom-saint-martin-saint-barthelemy-2020-2026",
    demo: false,
  },
  { label: "Signalements Sheapherd (au moins 3 personnes distinctes par cellule)", demo: false },
];

/** Un département : ses communes, l'activité par cellule et la moyenne de chaque commune. */
export class Department {
  readonly bbox: BBox;
  readonly places = new Map<string, Place>();
  private communes: { area: Area; shape: Shape }[];
  private districtOf: Map<string, Area> | null = null;
  private located = new Map<string, Located | null>();
  private readonly districtCommune: string | null;

  constructor(
    readonly file: DepartmentFile,
    private marseille: Marseille | null,
  ) {
    this.bbox = toBox(file.bbox);
    this.communes = file.communes.map(([code, name, rate, , off, polygons]) => {
      const shape = decodeShape(polygons);
      return { area: newArea(code, name, rate, off), shape };
    });
    this.districtCommune = file.districts?.commune ?? null;
    if (file.districts) {
      const off = file.communes.find((c) => c[0] === this.districtCommune)?.[4] ?? null;
      const areas = new Map(file.districts.areas.map(([code, name, rate]) => [code, newArea(code, name, rate, off)]));
      this.districtOf = new Map(Object.entries(file.districts.cells).map(([c, code]) => [longId(c), areas.get(code)!]));
      marseille?.setAreas(areas);
    }
    for (const [c, establishments, shops, bars, stops, station] of file.cells) {
      this.places.set(longId(c), { establishments, shops, bars, stops, station: station === 1 });
    }
    // Effet de lieu moyen de chaque commune : sert à répartir le chiffre officiel entre ses cellules.
    const byArea = new Map<Area, Place[]>();
    for (const [h3, place] of this.places) {
      const area = this.locate(h3)?.area;
      if (!area) continue;
      const list = byArea.get(area);
      if (list) list.push(place);
      else byArea.set(area, [place]);
    }
    for (const [area, places] of byArea) {
      area.averagePlace = averagePlaceEffect(places);
      area.cellCount = places.length;
    }
  }

  /** Commune (ou arrondissement) et quartier qui contiennent le centre de la cellule. */
  locate(h3: string): Located | null {
    let found = this.located.get(h3);
    if (found === undefined) {
      found = this.search(h3);
      this.located.set(h3, found);
    }
    return found;
  }

  private search(h3: string): Located | null {
    const district = this.districtOf?.get(h3);
    if (district) return { area: district, quartier: null };
    const [lat, lng] = cellToLatLng(h3);
    const inMarseille = this.marseille?.locate(lat, lng);
    if (inMarseille) return inMarseille;
    const commune = this.communes.find((c) => contains(c.shape, lat, lng));
    if (!commune) return null;
    // À Marseille, hors des 111 quartiers officiels, c'est la mer.
    if (this.marseille && commune.area.code === this.districtCommune) return null;
    return { area: commune.area, quartier: null };
  }
}

/** Contours officiels des 111 quartiers de Marseille, rattachés à leur arrondissement. */
class Marseille {
  private quartiers: { name: string; code: string; shape: Shape }[];
  private areas = new Map<string, Area>();

  constructor() {
    const file = readJson<{ quartiers: { name: string; area: string; polygons: [number, number][][][] }[] }>(
      "marseille-quartiers.json",
    );
    this.quartiers = file.quartiers.map((q) => {
      const polygons = q.polygons.map((rings) => rings.map((r) => r.flat()));
      return { name: q.name, code: q.area, shape: { polygons, box: boxOf(polygons) } };
    });
  }

  setAreas(areas: Map<string, Area>) {
    this.areas = areas;
  }

  locate(lat: number, lng: number): Located | null {
    const q = this.quartiers.find((x) => contains(x.shape, lat, lng));
    const area = q && this.areas.get(q.code);
    return area ? { area, quartier: q.name } : null;
  }
}

interface OverviewFile {
  /** Par résolution : [cellule, niveau de jour, niveau de nuit] ; -1 = pas de données. */
  [resolution: string]: [string, number, number][];
}

/**
 * Grille de vigilance de toute la France. Les départements sont lus à la demande : un petit serveur
 * ne garde en mémoire que ceux que l'on regarde. Le score est recalculé à chaque requête
 * (jour/nuit, nouveaux signalements).
 */
export class VigilanceGrid {
  private index = Object.entries(readJson<Record<string, [number, number, number, number]>>("france/index.json")).map(
    ([code, box]) => ({ code, box: toBox(box) }),
  );
  private loaded = new Map<string, Department>();
  private lamps = loadLamps("marseille-eclairage.json");
  private overview: Map<number, Map<string, [number, number]>> | null = null;

  get departments() {
    return this.index.map((d) => d.code);
  }

  department(code: string): Department {
    let d = this.loaded.get(code);
    if (d) this.loaded.delete(code);
    else d = new Department(readGz<DepartmentFile>(`france/${code}.json.gz`), code === "13" ? new Marseille() : null);
    // Le plus récent en dernier ; on oublie le plus ancien.
    this.loaded.set(code, d);
    if (this.loaded.size > MAX_LOADED) this.loaded.delete(this.loaded.keys().next().value!);
    return d;
  }

  /** Nombre de points lumineux de la cellule, ou null si la ville n'a pas publié son inventaire. */
  lampsAt(h3: string): number | null {
    if (!this.lamps) return null;
    const known = this.lamps.counts[h3];
    if (known !== undefined) return known;
    return this.find(h3)?.located.area.code.startsWith("132") ? 0 : null;
  }

  /** true si la commune éteint son éclairage une partie de la nuit. */
  lightsOffAt(h3: string): boolean {
    return this.find(h3)?.located.area.lightsOff === true;
  }

  /** Niveau de vigilance de chaque cellule demandée (pour le calcul d'itinéraire). Sans données : absent. */
  levels(incidents: Incident[], night: boolean, cells: Iterable<string>): Map<string, number> {
    const byCell = groupIncidents(incidents);
    const out = new Map<string, number>();
    for (const h3 of cells) {
      const level = this.evaluate(h3, byCell, night)?.vigilance.level;
      if (level != null) out.set(h3, level);
    }
    return out;
  }

  /** Cellules dont le centre est dans le rectangle, à la finesse adaptée à sa taille. */
  query(
    bbox: BBox,
    incidents: Incident[],
    night: boolean,
    limit = 1500,
  ): { cells: VigilanceCell[]; truncated: boolean; resolution: number; sources: Source[] } {
    const resolution = resolutionFor(bbox);
    const ring = [
      [bbox.south, bbox.west],
      [bbox.north, bbox.west],
      [bbox.north, bbox.east],
      [bbox.south, bbox.east],
    ];
    const cells: VigilanceCell[] = [];
    let marseille = false;
    if (resolution <= OVERVIEW_RESOLUTIONS[0]) {
      const levels = this.loadOverview().get(resolution)!;
      // Vue très large : le rectangle peut couvrir le globe, on parcourt plutôt les cellules françaises.
      const wanted =
        resolution === OVERVIEW_RESOLUTIONS.at(-1) ? [...levels.keys()].filter((h3) => inBox(cellToLatLng(h3), bbox)) : polygonToCells(ring, resolution);
      for (const h3 of wanted) {
        const pair = levels.get(h3);
        if (pair) cells.push(sectorCell(h3, pair[night ? 1 : 0], null));
      }
    } else {
      const byCell = groupIncidents(incidents);
      for (const h3 of polygonToCells(ring, resolution)) {
        if (resolution === H3_RESOLUTION) {
          const v = this.evaluate(h3, byCell, night);
          if (!v) continue;
          marseille ||= v.located.quartier != null;
          cells.push({
            ...v.vigilance,
            h3,
            polygon: boundary(h3),
            area: v.located.area.name,
            quartier: v.located.quartier,
          });
        } else {
          const s = this.sector(h3, byCell, night);
          if (s) cells.push(sectorCell(h3, s.value == null ? -1 : valueToLevel(s.value), s.area));
        }
      }
    }
    const sources = marseille && this.lamps
      ? [
          ...NATIONAL_SOURCES.slice(0, -1),
          { label: "Ville de Marseille, éclairage public 2023", url: this.lamps.url, demo: false },
          { label: "Quartiers de Marseille", url: "https://www.data.gouv.fr/datasets/quartiers-de-marseille-1", demo: false },
          NATIONAL_SOURCES.at(-1)!,
        ]
      : NATIONAL_SOURCES;
    return { cells: cells.slice(0, limit), truncated: cells.length > limit, resolution, sources };
  }

  /** Moyenne d'une cellule large : ses cellules fines, pondérées par leur activité. */
  private sector(h3: string, byCell: Map<string, Incident[]>, night: boolean): { value: number | null; area: string } | null {
    const center = this.find(centerChild(h3));
    const mean = new WeightedLevel();
    for (const child of cellToChildren(h3, H3_RESOLUTION)) {
      const place = this.find(child)?.department.places.get(child);
      if (place) mean.add(this.evaluate(child, byCell, night)!.vigilance.value, place.establishments);
    }
    if (!center) return null;
    const value = mean.empty ? this.evaluate(centerChild(h3), byCell, night)!.vigilance.value : mean.value;
    return { value, area: center.located.area.name };
  }

  /** Niveau d'une cellule fine, ou null si elle est hors de France. */
  evaluate(h3: string, byCell: Map<string, Incident[]>, night: boolean): { vigilance: CellVigilance; located: Located } | null {
    const hit = this.find(h3);
    if (!hit) return null;
    const { area } = hit.located;
    const incidents = byCell.get(h3) ?? [];
    const vigilance = cellVigilance(
      {
        prior: area,
        place: hit.department.places.get(h3) ?? NOWHERE,
        lamps: hit.located.quartier != null && this.lamps ? this.lamps.counts[h3] ?? 0 : null,
        lightsOff: area.lightsOff,
        incidents,
      },
      {
        averagePlace: area.averagePlace,
        expectedReportsPerCell: incidents.length > 0 ? this.reportsIn(area, hit.department, byCell) / Math.max(area.cellCount, 1) : 0,
      },
      night,
    );
    return { vigilance, located: hit.located };
  }

  private reportsIn(area: Area, department: Department, byCell: Map<string, Incident[]>) {
    let n = 0;
    for (const [h3, list] of byCell) {
      if (inBox(cellToLatLng(h3), department.bbox) && department.locate(h3)?.area === area) n += list.length;
    }
    return n;
  }

  private find(h3: string): { department: Department; located: Located } | null {
    const center = cellToLatLng(h3);
    for (const { code, box } of this.index) {
      if (!inBox(center, box)) continue;
      const department = this.department(code);
      const located = department.locate(h3);
      if (located) return { department, located };
    }
    return null;
  }

  private loadOverview() {
    this.overview ??= new Map(
      Object.entries(readGz<OverviewFile>("france/apercu.json.gz")).map(([res, rows]) => [
        Number(res),
        new Map(rows.map(([c, day, night]) => [longId(c, Number(res)), [day, night] as [number, number]])),
      ]),
    );
    return this.overview;
  }
}

/** Moyenne pondérée des niveaux connus ; « sans données » si la majorité du poids n'a pas de chiffres. */
export class WeightedLevel {
  private sum = 0;
  private known = 0;
  private unknown = 0;
  add(value: number | null, establishments: number) {
    const w = establishments + 0.1;
    if (value == null) this.unknown += w;
    else {
      this.sum += value * w;
      this.known += w;
    }
  }
  get empty() {
    return this.known + this.unknown === 0;
  }
  get value(): number | null {
    return this.known >= this.unknown && this.known > 0 ? this.sum / this.known : null;
  }
}

function sectorCell(h3: string, level: number, area: string | null): VigilanceCell {
  const known = level >= 0;
  return {
    h3,
    polygon: boundary(h3),
    level: known ? (level as VigilanceLevel) : null,
    label: known ? VIGILANCE_LABELS[level as VigilanceLevel] : NO_DATA_LABEL,
    value: null,
    area,
    quartier: null,
    factors: [{ label: "Moyenne du secteur : zoome pour voir le détail", effect: 1 }],
  };
}

export function resolutionFor(b: BBox): number {
  const km2 = (b.north - b.south) * 111.2 * (b.east - b.west) * 111.2 * Math.cos((((b.north + b.south) / 2) * Math.PI) / 180);
  for (let res = H3_RESOLUTION; res > 4; res--) {
    if (km2 / getHexagonAreaAvg(res, "km2") <= CELLS_PER_VIEW) return res;
  }
  return 4;
}

/** Les identifiants sont stockés sans leur préfixe (« 8 » + résolution) ni leurs « f » de fin. */
export const shortId = (h3: string) => h3.slice(2).replace(/f+$/, "");
const longId = (short: string, resolution = H3_RESOLUTION) => `8${resolution}${short}`.padEnd(15, "f");

/** Cellule fine située au centre d'une cellule large. */
function centerChild(h3: string) {
  const [lat, lng] = cellToLatLng(h3);
  return latLngToCell(lat, lng, H3_RESOLUTION);
}

const boundary = (h3: string) => cellToBoundary(h3).map(([lat, lng]) => ({ lat, lng }));

export function groupIncidents(incidents: Incident[]) {
  const map = new Map<string, Incident[]>();
  for (const i of incidents) {
    const h3 = latLngToCell(i.position.lat, i.position.lng, H3_RESOLUTION);
    const list = map.get(h3);
    if (list) list.push(i);
    else map.set(h3, [i]);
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
function loadLamps(name: string): LampsFile | null {
  if (!existsSync(new URL(name, dataDir))) return null;
  const file = readJson<LampsFile>(name);
  if (file.resolution !== H3_RESOLUTION) throw new Error(`${name} : résolution H3 ${file.resolution}, attendu ${H3_RESOLUTION}`);
  return file;
}

const newArea = (code: string, name: string, rate: number | null, off: 0 | 1 | null): Area => ({
  code,
  name,
  rate,
  lightsOff: off == null ? null : off === 1,
  averagePlace: 1,
  cellCount: 0,
});

function decodeShape(polygons: number[][][]): Shape {
  const out = polygons.map((rings) =>
    rings.map((deltas) => {
      const ring = new Array<number>(deltas.length);
      let lat = 0;
      let lng = 0;
      for (let i = 0; i < deltas.length; i += 2) {
        lat += deltas[i];
        lng += deltas[i + 1];
        ring[i] = lat / 1e4;
        ring[i + 1] = lng / 1e4;
      }
      return ring;
    }),
  );
  return { polygons: out, box: boxOf(out) };
}

function boxOf(polygons: number[][][]): BBox {
  const box = { south: 90, west: 180, north: -90, east: -180 };
  for (const [outer] of polygons) {
    for (let i = 0; i < outer.length; i += 2) {
      box.south = Math.min(box.south, outer[i]);
      box.north = Math.max(box.north, outer[i]);
      box.west = Math.min(box.west, outer[i + 1]);
      box.east = Math.max(box.east, outer[i + 1]);
    }
  }
  return box;
}

function contains(s: Shape, lat: number, lng: number) {
  if (!inBox([lat, lng], s.box)) return false;
  return s.polygons.some(([outer, ...holes]) => inRing(lat, lng, outer) && !holes.some((h) => inRing(lat, lng, h)));
}

function inRing(lat: number, lng: number, r: number[]) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i] > lat !== r[j] > lat && lng < ((r[j + 1] - r[i + 1]) * (lat - r[i])) / (r[j] - r[i]) + r[i + 1]) inside = !inside;
  }
  return inside;
}

const inBox = ([lat, lng]: number[], b: BBox) => lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
const toBox = ([south, west, north, east]: [number, number, number, number]): BBox => ({ south, west, north, east });
