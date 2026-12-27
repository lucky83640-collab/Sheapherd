import { readFileSync, readdirSync } from "node:fs";
import { cellToBoundary, cellToChildren, cellToLatLng, cellToParent, gridDisk, latLngToCell } from "h3-js";
import {
  NO_DATA_LABEL,
  VIGILANCE_LABELS,
  countryCellVigilance,
  type CellVigilance,
  type Incident,
  type LatLng,
  type VigilanceLevel,
} from "@sheapherd/core";
import type { HotSpot, HotSpotRow } from "./areas.js";
import { WeightedLevel, readGz, type BBox, type Source, type VigilanceCell, type ViewKind } from "./grid.js";

/**
 * Pays hors de France : données produites par scripts/pays/, un dossier par pays (docs/VIGILANCE-MONDE.md).
 * Tout est en cellules H3, y compris les vues larges : aucun contour administratif n'est nécessaire.
 */
interface CountryIndex {
  name: string;
  /** true : l'effet du lieu vient de faits localisés par la police ; false : estimé d'après le type de lieu. */
  measured: boolean;
  /** Régions sans chiffres, dites telles quelles à l'utilisateur. */
  gaps?: string;
  sources: { label: string; url?: string }[];
  /** Cellules de résolution 3 qui ont un fichier. */
  tiles: string[];
  /** [nom, indice] ; indice 1 = moyenne du pays. */
  areas: [string, number | null][];
}
/** [cellule, district (-1 : pas de données), effet du lieu × 100, lieux, plusieurs bars] */
type CellRow = [string, number, number, number, 0 | 1];
/** [cellule, district, niveau de jour, de nuit (-1 : pas de données), part en zone élevée de jour, de nuit (%)] */
type WideRow = [string, number, number, number, number, number];
interface Overview {
  wide: Record<string, WideRow[]>;
  hotSpots: { day: HotSpotRow[]; night: HotSpotRow[] };
}

interface Cell {
  area: number;
  local: number;
  activity: number;
  bars: boolean;
}

const TILE_RESOLUTION = 3;
const FINE = 9;
const SECTOR = 8;
/** Tuiles gardées en mémoire (environ 12 000 km² chacune). */
const MAX_TILES = 16;
/** Au-delà, les cellules de 45 km deviennent trop petites à l'écran. */
const CONTINENT_KM2 = 2_500_000;
const WIDE_VIEWS = {
  commune: { resolution: 6, width: "7 km" },
  intercommunalite: { resolution: 5, width: "20 km" },
  departement: { resolution: 4, width: "50 km" },
  continent: { resolution: 3, width: "130 km" },
};

export class Country {
  private readonly index: CountryIndex;
  private readonly tiles: Set<string>;
  private loaded = new Map<string, Map<string, Cell>>();
  private overview: Overview | null = null;

  constructor(readonly code: string) {
    this.index = JSON.parse(readFileSync(new URL(`${code}/index.json`, countriesDir), "utf8")) as CountryIndex;
    this.tiles = new Set(this.index.tiles);
  }

  get sources(): Source[] {
    const list: Source[] = this.index.sources.map((s) => ({ ...s, demo: false }));
    list.push({ label: `${this.index.name} : niveaux comparés à la moyenne de ce pays, pas à celle de la France`, demo: false });
    if (this.index.gaps) list.push({ label: `Sans données : ${this.index.gaps}`, demo: false });
    return list;
  }

  private tile(id: string): Map<string, Cell> | null {
    if (!this.tiles.has(id)) return null;
    let t = this.loaded.get(id);
    if (t) this.loaded.delete(id);
    else {
      t = new Map(
        readGz<CellRow[]>(`pays/${this.code}/${id}.json.gz`).map(([c, area, local, activity, bars]) => [
          `89${c}`.padEnd(15, "f"),
          { area, local: local / 100, activity, bars: bars === 1 },
        ]),
      );
    }
    this.loaded.set(id, t);
    if (this.loaded.size > MAX_TILES) this.loaded.delete(this.loaded.keys().next().value!);
    return t;
  }

  private cell(h3: string): Cell | undefined {
    return this.tile(cellToParent(h3, TILE_RESOLUTION))?.get(h3);
  }

  /** Cellule connue, ou cellule vide entourée de cellules connues (parc, champ) : district de ses voisines. */
  private locate(h3: string, around: Map<string, number | null>): Cell | null {
    const known = this.cell(h3);
    if (known) return known;
    const sector = cellToParent(h3, SECTOR);
    let area = around.get(sector);
    if (area === undefined) {
      area = this.sectorArea(sector);
      around.set(sector, area);
    }
    return area === null ? null : { area, local: EMPTY_PLACE, activity: 0, bars: false };
  }

  /** District le plus présent dans un secteur ; à défaut dans ses voisins, s'ils sont au moins trois à être connus. */
  private sectorArea(sector: string): number | null {
    const votes = new Map<number, number>();
    const count = (s: string) => {
      let any = false;
      for (const child of cellToChildren(s, FINE)) {
        const c = this.cell(child);
        if (!c) continue;
        any = true;
        votes.set(c.area, (votes.get(c.area) ?? 0) + 1);
      }
      return any;
    };
    if (!count(sector) && gridDisk(sector, 1).filter((s) => s !== sector && count(s)).length < 3) return null;
    return [...votes].sort((a, b) => b[1] - a[1])[0][0];
  }

  private evaluate(h3: string, cell: Cell, incidents: Map<string, Incident[]>, night: boolean): CellVigilance {
    const [name, rate] = this.index.areas[cell.area] ?? [null, null];
    return countryCellVigilance(
      {
        prior: name === null ? undefined : { code: String(cell.area), name, rate },
        local: cell.local,
        measured: this.index.measured,
        bars: cell.bars,
        incidents: incidents.get(h3) ?? [],
      },
      night,
    );
  }

  private areaName = (i: number) => this.index.areas[i]?.[0] ?? null;

  fine(ids: string[], incidents: Map<string, Incident[]>, night: boolean): VigilanceCell[] {
    const around = new Map<string, number | null>();
    return ids.flatMap((h3) => {
      const cell = this.locate(h3, around);
      if (!cell) return [];
      return [{ ...this.evaluate(h3, cell, incidents, night), h3, polygon: boundary(h3), area: this.areaName(cell.area), quartier: null, highShare: null }];
    });
  }

  sectors(ids: string[], incidents: Map<string, Incident[]>, night: boolean): VigilanceCell[] {
    const around = new Map<string, number | null>();
    return ids.flatMap((h3) => {
      const [lat, lng] = cellToLatLng(h3);
      const center = latLngToCell(lat, lng, FINE);
      const middle = this.locate(center, around);
      if (!middle) return [];
      const mean = new WeightedLevel();
      for (const child of cellToChildren(h3, FINE)) {
        const cell = this.cell(child);
        if (cell) mean.add(this.evaluate(child, cell, incidents, night).value, cell.activity);
      }
      if (mean.empty) mean.add(this.evaluate(center, middle, incidents, night).value, 0);
      return [average(h3, mean.level, mean.highShare, this.areaName(middle.area), "Moyenne d'un secteur d'environ 1 km")];
    });
  }

  wide(kind: Exclude<ViewKind, "cellule" | "secteur">, bbox: BBox, km2: number, night: boolean) {
    this.overview ??= readGz<Overview>(`pays/${this.code}/apercu.json.gz`);
    const { resolution, width } = WIDE_VIEWS[kind === "departement" && km2 > CONTINENT_KM2 ? "continent" : kind];
    const cells: VigilanceCell[] = [];
    for (const [h3, area, day, dark, dayShare, darkShare] of this.overview.wide[resolution]) {
      const polygon = boundary(h3);
      if (!touches(polygon, bbox)) continue;
      const level = night ? dark : day;
      const note = level < 0 ? "Pas de chiffres officiels publiés ici" : `Moyenne d'une zone d'environ ${width}, à préciser en zoomant`;
      cells.push(average(h3, level, night ? darkShare : dayShare, this.areaName(area), note));
    }
    const hotSpots: (HotSpot & { weight: number })[] = this.overview.hotSpots[night ? "night" : "day"]
      .filter(([, lat, lng]) => lat >= bbox.south && lat <= bbox.north && lng >= bbox.west && lng <= bbox.east)
      .map(([name, lat, lng, level, weight]) => ({ name, position: { lat, lng }, level, label: VIGILANCE_LABELS[level], weight }));
    return { cells, hotSpots, legend: `Niveau courant par zone de ${width}` };
  }
}

/** Effet d'un lieu sans activité ni fait connu : le plancher de la formule. */
const EMPTY_PLACE = 0.7;
const countriesDir = new URL("../../data/pays/", import.meta.url);

export const loadCountries = (): Country[] =>
  readdirSync(countriesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => new Country(d.name));

function average(h3: string, level: number, highShare: number, area: string | null, note: string): VigilanceCell {
  const known = level >= 0;
  return {
    h3,
    polygon: boundary(h3),
    level: known ? (level as VigilanceLevel) : null,
    label: known ? VIGILANCE_LABELS[level as VigilanceLevel] : NO_DATA_LABEL,
    value: null,
    area,
    quartier: null,
    highShare: known ? highShare : null,
    factors: [{ label: note, effect: 1 }],
  };
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
const boundary = (h3: string): LatLng[] => cellToBoundary(h3).map(([lat, lng]) => ({ lat: round5(lat), lng: round5(lng) }));

function touches(polygon: LatLng[], b: BBox) {
  const lats = polygon.map((p) => p.lat);
  const lngs = polygon.map((p) => p.lng);
  // À cheval sur l'antiméridien : non dessiné, la forme ferait le tour de la carte.
  if (Math.max(...lngs) - Math.min(...lngs) > 180) return false;
  return Math.min(...lats) <= b.north && Math.max(...lats) >= b.south && Math.min(...lngs) <= b.east && Math.max(...lngs) >= b.west;
}
