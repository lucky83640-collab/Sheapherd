import { cellToLatLng, polygonToCells } from "h3-js";
import { priorEffect, type CellVigilance } from "@sheapherd/core";
import { H3_RESOLUTION, type VigilanceGrid } from "./grid.js";

/**
 * Données embarquées dans le widget iPhone : il doit marcher sans réseau, et la
 * position ne doit pas quitter le téléphone. Marseille seulement pour l'instant.
 * Les signalements récents n'y sont pas (ils demandent le serveur) ; tout le reste
 * vient du même calcul que la carte.
 */
export interface WidgetData {
  city: string;
  /** Rayon (m) au-delà duquel un point n'appartient à aucune cellule. */
  cellRadius: number;
  areas: string[];
  /** [nom du quartier, index dans areas] */
  quartiers: [string, number][];
  /** Explications affichées par le widget moyen. */
  reasons: string[];
  /** [lat × 1e5, lng × 1e5, quartier, niveau de jour, de nuit, explication de jour, de nuit] (index) */
  cells: [number, number, number, number, number, number, number][];
}

/** Boîte autour de la commune de Marseille ; seules les cellules d'un quartier officiel sont gardées. */
const MARSEILLE = [
  [43.15, 5.2],
  [43.42, 5.2],
  [43.42, 5.56],
  [43.15, 5.56],
];

export function buildWidgetData(grid: VigilanceGrid): WidgetData {
  const areas = new Index();
  const quartiers = new Index();
  const quartierRows: [string, number][] = [];
  const reasons = new Index();
  const cells: WidgetData["cells"] = [];
  for (const h3 of polygonToCells(MARSEILLE, H3_RESOLUTION).sort()) {
    const day = grid.evaluate(h3, new Map(), false);
    if (!day?.located.quartier) continue;
    const night = grid.evaluate(h3, new Map(), true)!;
    if (day.vigilance.level == null || night.vigilance.level == null) continue;
    const { area, quartier } = day.located;
    const areaIndex = areas.of(area.name.replace(/^Marseille /, ""));
    const q = quartiers.of(`${quartier}|${area.code}`);
    quartierRows[q] ??= [quartier, areaIndex];
    const official = officialReason(priorEffect(area));
    const [lat, lng] = cellToLatLng(h3);
    cells.push([
      Math.round(lat * 1e5),
      Math.round(lng * 1e5),
      q,
      day.vigilance.level,
      night.vigilance.level,
      reasons.of(explain(day.vigilance, official)),
      reasons.of(explain(night.vigilance, official)),
    ]);
  }
  return { city: "Marseille", cellRadius: 210, areas: areas.values, quartiers: quartierRows, reasons: reasons.values, cells };
}

/** Le lieu et l'éclairage d'abord (propres à la cellule), puis le chiffre officiel de l'arrondissement. */
function explain(v: CellVigilance, official: string) {
  const local = v.factors.slice(1).map((f) => f.label).filter((label) => label !== "Nuit");
  return [...local, official].join(" · ");
}

function officialReason(effect: number) {
  if (effect > 1.05) return "Plus de faits recensés que la moyenne nationale";
  if (effect < 0.95) return "Moins de faits recensés que la moyenne nationale";
  return "Faits recensés proches de la moyenne nationale";
}

class Index {
  readonly values: string[] = [];
  private positions = new Map<string, number>();
  of(value: string) {
    let i = this.positions.get(value);
    if (i === undefined) {
      i = this.values.push(value) - 1;
      this.positions.set(value, i);
    }
    return i;
  }
}
