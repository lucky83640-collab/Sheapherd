import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { cellToBoundary, cellToChildren, cellToLatLng, latLngToCell, polygonToCells } from "h3-js";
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
import { AreaLayer, MAX_HOT_SPOTS, type AreaKind, type HotSpot } from "./areas.js";
import { loadCountries } from "./countries.js";

/** Résolution H3 la plus fine : 9 ≈ cellules de 0,1 km² (~170 m de côté). */
export const H3_RESOLUTION = 9;
/** Vue intermédiaire : secteurs d'environ 1 km. */
export const SECTOR_RESOLUTION = 8;
/**
 * Découpage affiché selon la surface visible (km², marge de l'app comprise). Chaque seuil garde
 * quelques centaines de formes à l'écran au plus : lisible, et fluide sur un téléphone.
 */
const VIEW_LIMITS: [number, ViewKind][] = [
  [75, "cellule"],
  [600, "secteur"],
  [9_000, "commune"],
  [130_000, "intercommunalite"],
  [Infinity, "departement"],
];
/** Départements gardés en mémoire (chacun pèse quelques Mo une fois décodé). */
const MAX_LOADED = 12;

export type ViewKind = "cellule" | "secteur" | AreaKind;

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
  /** Vues larges : part de l'activité (%) située en zone élevée ou très élevée. null pour une cellule fine. */
  highShare: number | null;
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
export const readGz = <T>(name: string) => JSON.parse(gunzipSync(readFileSync(new URL(name, dataDir))).toString("utf8")) as T;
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
  { label: "Signalements Shepherd (au moins 3 personnes distinctes par cellule)", demo: false },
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

/**
 * Grille de vigilance : toute la France, et les autres pays par countries.ts. Les départements sont lus à la demande : un petit serveur
 * ne garde en mémoire que ceux que l'on regarde. Le score est recalculé à chaque requête
 * (jour/nuit, nouveaux signalements).
 */
export class VigilanceGrid {
  private index = Object.entries(readJson<Record<string, [number, number, number, number]>>("france/index.json")).map(
    ([code, box]) => ({ code, box: toBox(box) }),
  );
  private loaded = new Map<string, Department>();
  private lamps = loadLamps("marseille-eclairage.json");
  private areas: AreaLayer | null = null;
  private countries = loadCountries();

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

  /** Zones du rectangle, découpées selon sa taille : du département à la cellule de 170 m. */
  query(bbox: BBox, incidents: Incident[], night: boolean, limit = 2500): VigilanceView {
    const kind = viewKindFor(bbox);
    const cells: VigilanceCell[] = [];
    let hotSpots: HotSpot[] = [];
    let marseille = false;
    let legend: string | null = null;
    let french = 0;
    const abroad: Source[] = [];
    if (kind === "cellule" || kind === "secteur") {
      const resolution = kind === "cellule" ? H3_RESOLUTION : SECTOR_RESOLUTION;
      const ring = [
        [bbox.south, bbox.west],
        [bbox.north, bbox.west],
        [bbox.north, bbox.east],
        [bbox.south, bbox.east],
      ];
      const byCell = groupIncidents(incidents);
      const ids = polygonToCells(ring, resolution);
      for (const h3 of ids) {
        if (kind === "cellule") {
          const v = this.evaluate(h3, byCell, night);
          if (!v) continue;
          marseille ||= v.located.quartier != null;
          cells.push({
            ...v.vigilance,
            h3,
            polygon: boundary(h3),
            area: v.located.area.name,
            quartier: v.located.quartier,
            highShare: null,
          });
        } else {
          const s = this.sector(h3, byCell, night);
          if (s) cells.push(s);
        }
      }
      // Ce que la France ne couvre pas est demandé aux autres pays.
      french = cells.length;
      if (french < ids.length) {
        const done = new Set(cells.map((c) => c.h3));
        const rest = ids.filter((h3) => !done.has(h3));
        for (const country of this.countries) {
          const found = kind === "cellule" ? country.fine(rest, byCell, night) : country.sectors(rest, byCell, night);
          if (found.length > 0) abroad.push(...country.sources);
          cells.push(...found);
        }
      }
    } else {
      this.areas ??= new AreaLayer();
      cells.push(...this.areas.query(kind, bbox, night));
      french = cells.length;
      const spots = this.areas.hot(bbox, night);
      for (const country of this.countries) {
        const found = country.wide(kind, bbox, areaKm2(bbox), night);
        if (found.cells.length === 0) continue;
        cells.push(...found.cells);
        spots.push(...found.hotSpots);
        abroad.push(...country.sources);
        if (french === 0) legend = found.legend;
      }
      hotSpots = spots
        .sort((a, b) => b.weight - a.weight)
        .slice(0, MAX_HOT_SPOTS)
        .map(({ weight: _weight, ...spot }) => spot);
    }
    const national = marseille && this.lamps
      ? [
          ...NATIONAL_SOURCES.slice(0, -1),
          { label: "Ville de Marseille, éclairage public 2023", url: this.lamps.url, demo: false },
          { label: "Quartiers de Marseille", url: "https://www.data.gouv.fr/datasets/quartiers-de-marseille-1", demo: false },
          NATIONAL_SOURCES.at(-1)!,
        ]
      : NATIONAL_SOURCES;
    const sources =
      abroad.length === 0 ? national : french > 0 ? [...national, ...abroad] : [...abroad, NATIONAL_SOURCES.at(-1)!];
    return {
      kind,
      // Les versions installées de l'app reconnaissent le détail à la résolution 9.
      resolution: kind === "cellule" ? H3_RESOLUTION : SECTOR_RESOLUTION,
      cells: cells.slice(0, limit),
      truncated: cells.length > limit,
      hotSpots,
      legend,
      sources,
    };
  }

  /** Moyenne d'un secteur : ses cellules fines, pondérées par leur activité. */
  private sector(h3: string, byCell: Map<string, Incident[]>, night: boolean): VigilanceCell | null {
    const [lat, lng] = cellToLatLng(h3);
    const centerCell = latLngToCell(lat, lng, H3_RESOLUTION);
    const center = this.find(centerCell);
    if (!center) return null;
    const mean = new WeightedLevel();
    for (const child of cellToChildren(h3, H3_RESOLUTION)) {
      const place = this.find(child)?.department.places.get(child);
      if (place) mean.add(this.evaluate(child, byCell, night)!.vigilance.value, place.establishments);
    }
    // Secteur sans aucune activité (forêt, montagne) : niveau de son centre.
    if (mean.empty) mean.add(this.evaluate(centerCell, byCell, night)!.vigilance.value, 0);
    const level = mean.level;
    return {
      h3,
      polygon: boundary(h3),
      level: level < 0 ? null : (level as VigilanceLevel),
      label: level < 0 ? NO_DATA_LABEL : VIGILANCE_LABELS[level as VigilanceLevel],
      value: null,
      area: center.located.area.name,
      quartier: center.located.quartier,
      highShare: level < 0 ? null : mean.highShare,
      factors: [{ label: "Moyenne d'un secteur d'environ 1 km", effect: 1 }],
    };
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
}

/**
 * Moyenne des niveaux connus ; « sans données » si la majorité de l'activité est dans des communes sans chiffres.
 * La part en zone élevée est toujours pondérée par l'activité.
 */
export class WeightedLevel {
  private sum = 0;
  private weight = 0;
  private known = 0;
  private unknown = 0;
  private high = 0;
  /** `weight` : poids dans la moyenne. Par défaut l'activité ; 1 pour que chaque lieu habité compte autant. */
  add(value: number | null, establishments: number, weight = establishments + 0.1) {
    if (value == null) {
      this.unknown += establishments + 0.1;
      return;
    }
    this.sum += value * weight;
    this.weight += weight;
    this.known += establishments + 0.1;
    if (valueToLevel(value) >= 3) this.high += establishments;
  }
  get empty() {
    return this.known + this.unknown === 0;
  }
  get value(): number | null {
    return this.known >= this.unknown && this.known > 0 ? this.sum / this.weight : null;
  }
  /** Niveau de la moyenne, ou -1 sans données. */
  get level() {
    return this.value == null ? -1 : valueToLevel(this.value);
  }
  /** Part (%) de l'activité connue en zone élevée ou très élevée. */
  get highShare() {
    return this.known > 0 ? Math.round((100 * this.high) / this.known) : 0;
  }
}

export interface VigilanceView {
  kind: ViewKind;
  resolution: number;
  cells: VigilanceCell[];
  truncated: boolean;
  hotSpots: HotSpot[];
  /** Titre de la légende quand le découpage n'est pas celui de la France, sinon null. */
  legend: string | null;
  sources: Source[];
}

const areaKm2 = (b: BBox) =>
  (b.north - b.south) * 111.2 * (b.east - b.west) * 111.2 * Math.cos((((b.north + b.south) / 2) * Math.PI) / 180);

export function viewKindFor(b: BBox): ViewKind {
  const km2 = areaKm2(b);
  return VIEW_LIMITS.find(([max]) => km2 <= max)![1];
}

/** Les identifiants sont stockés sans leur préfixe (« 89 ») ni leurs « f » de fin. */
const longId = (short: string) => `89${short}`.padEnd(15, "f");
const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
const boundary = (h3: string) => cellToBoundary(h3).map(([lat, lng]) => ({ lat: round5(lat), lng: round5(lng) }));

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

export function boxOf(polygons: number[][][]): BBox {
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
