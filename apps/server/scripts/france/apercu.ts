#!/usr/bin/env -S npx tsx
/**
 * Précalcule les niveaux des vues larges (région, pays) dans data/france/apercu.json.gz.
 * À relancer après construire.py, ou après tout changement de la formule (packages/core/src/vigilance.ts).
 *
 * Usage : npm run build -w @sheapherd/core && npx tsx apps/server/scripts/france/apercu.ts
 */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { cellToLatLng, cellToParent, latLngToCell, polygonToCells } from "h3-js";
import { valueToLevel } from "@sheapherd/core";
import { H3_RESOLUTION, OVERVIEW_RESOLUTIONS, VigilanceGrid, WeightedLevel, shortId } from "../../src/vigilance/grid.js";

const grid = new VigilanceGrid();
const none = new Map();
type Pair = { day: WeightedLevel; night: WeightedLevel };
const levels = new Map(OVERVIEW_RESOLUTIONS.map((r) => [r, new Map<string, Pair>()]));
const slot = (res: (typeof OVERVIEW_RESOLUTIONS)[number], h3: string) => {
  const map = levels.get(res)!;
  let pair = map.get(h3);
  if (!pair) map.set(h3, (pair = { day: new WeightedLevel(), night: new WeightedLevel() }));
  return pair;
};
const share = { known: 0, unknown: 0, day: [0, 0, 0, 0, 0], night: [0, 0, 0, 0, 0] };

for (const code of grid.departments) {
  const department = grid.department(code);
  const { south, north, west, east } = department.bbox;
  // Cellules avec activité : elles font la moyenne de chaque secteur.
  for (const [h3, place] of department.places) {
    if (!department.locate(h3)) continue;
    const day = grid.evaluate(h3, none, false)!.vigilance;
    const night = grid.evaluate(h3, none, true)!.vigilance;
    for (const res of OVERVIEW_RESOLUTIONS) {
      const pair = slot(res, cellToParent(h3, res));
      pair.day.add(day.value, place.establishments);
      pair.night.add(night.value, place.establishments);
    }
    if (day.level == null) share.unknown += place.establishments;
    else {
      share.known += place.establishments;
      share.day[day.level] += place.establishments;
      share.night[night.level!] += place.establishments;
    }
  }
  // Secteurs sans aucune activité (forêts, montagnes) : niveau de leur centre.
  for (const h3 of polygonToCells([[south, west], [north, west], [north, east], [south, east]], OVERVIEW_RESOLUTIONS[0])) {
    const [lat, lng] = cellToLatLng(h3);
    const center = latLngToCell(lat, lng, H3_RESOLUTION);
    if (!department.locate(center)) continue;
    const pair = slot(OVERVIEW_RESOLUTIONS[0], h3);
    if (!pair.day.empty) continue;
    pair.day.add(grid.evaluate(center, none, false)!.vigilance.value, 0);
    pair.night.add(grid.evaluate(center, none, true)!.vigilance.value, 0);
  }
}

const level = (w: WeightedLevel) => (w.value == null ? -1 : valueToLevel(w.value));
const out = Object.fromEntries(
  [...levels].map(([res, map]) => [res, [...map].sort(([a], [b]) => (a < b ? -1 : 1)).map(([h3, p]) => [shortId(h3), level(p.day), level(p.night)])]),
);
const gz = gzipSync(JSON.stringify(out), { level: 9 });
writeFileSync(new URL("../../data/france/apercu.json.gz", import.meta.url), gz);
const pct = (xs: number[]) => xs.map((x) => `${((100 * x) / share.known).toFixed(1)} %`).join(" · ");
console.log(`${[...levels].map(([r, m]) => `rés. ${r} : ${m.size}`).join(", ")} ; ${(gz.length / 1000).toFixed(0)} ko`);
console.log(`Sans données : ${((100 * share.unknown) / (share.known + share.unknown)).toFixed(1)} % de l'activité`);
console.log(`Niveaux 0 à 4, jour : ${pct(share.day)}`);
console.log(`Niveaux 0 à 4, nuit : ${pct(share.night)}`);
