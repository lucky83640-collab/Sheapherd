import { cellToLatLng } from "h3-js";
import { priorEffect } from "@sheapherd/core";
import type { VigilanceGrid } from "./grid.js";

/**
 * Données embarquées dans le widget iPhone : il doit marcher sans réseau, et la
 * position ne doit pas quitter le téléphone. Les signalements récents n'y sont pas
 * (ils demandent le serveur) : le niveau vient des statistiques et de l'éclairage.
 */
export interface WidgetData {
  city: string;
  /** Rayon (m) au-delà duquel un point n'appartient à aucune cellule. */
  cellRadius: number;
  /** [nom de l'arrondissement, effet des statistiques officielles (1 = médiane)] */
  areas: [string, number][];
  /** [nom du quartier, index dans areas] */
  quartiers: [string, number][];
  /** [lat × 1e5, lng × 1e5, index du quartier, niveau de jour, niveau de nuit, éclairage : 0 faible, 1 moyen, 2 bon] */
  cells: [number, number, number, number, number, number][];
}

export function buildWidgetData(grid: VigilanceGrid): WidgetData {
  const world = { south: -90, west: -180, north: 90, east: 180 };
  const day = grid.query(world, [], false, Infinity).cells;
  const night = new Map(grid.query(world, [], true, Infinity).cells.map((c) => [c.h3, c]));
  const rates = grid.city.areas.map((a) => a.rate).sort((a, b) => a - b);
  const mid = rates.length / 2;
  const median = (rates[Math.ceil(mid) - 1] + rates[Math.floor(mid)]) / 2;

  const areas: WidgetData["areas"] = grid.city.areas.map((a) => [a.name, Math.round(priorEffect(a, median) * 100) / 100]);
  const quartiers: WidgetData["quartiers"] = [];
  const quartierIndex = new Map<string, number>();
  const cells = day
    .sort((a, b) => (a.h3 < b.h3 ? -1 : 1))
    .map((c): WidgetData["cells"][number] => {
      const key = `${c.quartier}|${c.area}`;
      let q = quartierIndex.get(key);
      if (q === undefined) {
        q = quartiers.length;
        quartierIndex.set(key, q);
        quartiers.push([c.quartier ?? "", areas.findIndex(([name]) => name === c.area)]);
      }
      const [lat, lng] = cellToLatLng(c.h3);
      const lighting = night.get(c.h3)!.factors.find((f) => /clair/.test(f.label))?.effect ?? 1;
      return [Math.round(lat * 1e5), Math.round(lng * 1e5), q, c.level, night.get(c.h3)!.level, lighting > 1 ? 0 : lighting < 1 ? 2 : 1];
    });
  return { city: grid.city.city, cellRadius: 210, areas, quartiers, cells };
}
