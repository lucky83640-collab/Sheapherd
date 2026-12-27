#!/usr/bin/env -S npx tsx
/**
 * Précalcule les niveaux des vues larges (départements, intercommunalités, communes) dans
 * data/france/apercu.json.gz. À relancer après construire.py et formes.py, ou après tout changement
 * de la formule (packages/core/src/vigilance.ts).
 *
 * Usage : npm run build -w @sheapherd/core && npx tsx apps/server/scripts/france/apercu.ts
 */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { cellToLatLng, cellsToMultiPolygon, latLngToCell, polygonToCells } from "h3-js";
import { valueToLevel } from "@sheapherd/core";
import { AREA_KINDS, type AreaLevels, type HotSpotRow, type OverviewFile, type ShapeRow, type ShapesFile } from "../../src/vigilance/areas.js";
import { H3_RESOLUTION, VigilanceGrid, WeightedLevel, readGz } from "../../src/vigilance/grid.js";

/** Une ville est signalée si au moins 5 % de son activité, et 200 établissements, sont en zone élevée. */
const MIN_HOT_SHARE = 5;
const MIN_HOT_WEIGHT = 200;

const grid = new VigilanceGrid();
const none = new Map();
const shapes = readGz<ShapesFile>("france/formes.json.gz");
const epciOf = new Map(shapes.intercommunalite.flatMap(([siren, , , members]) => (members ?? []).map((c) => [c, siren] as const)));
const communeName = new Map(shapes.commune.map(([code, name]) => [code, name]));
const cityOf = (code: string) => (/^751/.test(code) ? "75056" : /^6938/.test(code) ? "69123" : /^132/.test(code) ? "13055" : code);

type Pair = [day: WeightedLevel, night: WeightedLevel];
const stats = Object.fromEntries(AREA_KINDS.map((k) => [k, new Map<string, Pair>()])) as Record<(typeof AREA_KINDS)[number], Map<string, Pair>>;
/** Par ville : poids total, poids en zone élevée, poids en zone très élevée, centre des zones élevées. */
interface Hot { total: number; high: number; top: number; lat: number; lng: number }
const hot: [Map<string, Hot>, Map<string, Hot>] = [new Map(), new Map()];
const districtCells = new Map<string, { name: string; cells: string[] }>();
const share = { known: 0, unknown: 0, levels: [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]] };

const pairOf = (map: Map<string, Pair>, key: string) => {
  let p = map.get(key);
  if (!p) map.set(key, (p = [new WeightedLevel(), new WeightedLevel()]));
  return p;
};

for (const code of grid.departments) {
  const department = grid.department(code);
  for (const [h3, place] of department.places) {
    const located = department.locate(h3);
    if (!located) continue;
    const area = located.area.code;
    const city = cityOf(area);
    const w = place.establishments;
    const [lat, lng] = cellToLatLng(h3);
    // Chaque cellule habitée compte autant : la couleur montre le niveau courant du territoire. Pondérée par
    // l'activité, elle serait tirée par le centre des grandes villes, signalées à part (hotSpots).
    [false, true].forEach((night, n) => {
      const v = grid.evaluate(h3, none, night)!.vigilance;
      pairOf(stats.commune, area)[n].add(v.value, w, 1);
      pairOf(stats.departement, code)[n].add(v.value, w, 1);
      const epci = epciOf.get(city);
      if (epci) pairOf(stats.intercommunalite, epci)[n].add(v.value, w, 1);
      if (v.level == null) {
        if (n === 0) share.unknown += w;
        return;
      }
      if (n === 0) share.known += w;
      share.levels[n][v.level] += w;
      let h = hot[n].get(city);
      if (!h) hot[n].set(city, (h = { total: 0, high: 0, top: 0, lat: 0, lng: 0 }));
      h.total += w;
      if (v.level >= 3) {
        h.high += w;
        h.lat += lat * w;
        h.lng += lng * w;
        if (v.level === 4) h.top += w;
      }
    });
  }
  if (["75", "69", "13"].includes(code)) {
    const { south, north, west, east } = department.bbox;
    for (const h3 of polygonToCells([[south, west], [north, west], [north, east], [south, east]], H3_RESOLUTION)) {
      const area = department.locate(h3)?.area;
      if (!area || cityOf(area.code) === area.code) continue;
      const d = districtCells.get(area.code) ?? { name: area.name, cells: [] };
      d.cells.push(h3);
      districtCells.set(area.code, d);
    }
  }
}

// Communes sans aucune activité recensée : niveau du centre de leur contour.
for (const [code, , rings] of shapes.commune) {
  if (stats.commune.has(code) || cityOf(code) !== code || ["75056", "69123", "13055"].includes(code)) continue;
  const [lat, lng] = [rings[0][0] / 1e4, rings[0][1] / 1e4];
  const v = grid.evaluate(latLngToCell(lat, lng, H3_RESOLUTION), none, false);
  if (v?.located.area.code === code) pairOf(stats.commune, code).forEach((p, n) => p.add(grid.evaluate(latLngToCell(lat, lng, H3_RESOLUTION), none, n === 1)!.vigilance.value, 0));
}

const e4 = (x: number) => Math.round(x * 1e4);
const districts: ShapeRow[] = [...districtCells].sort().map(([code, { name, cells }]) => [
  code,
  name,
  cellsToMultiPolygon(cells)
    .map(([outer]) => outer)
    .sort((a, b) => b.length - a.length)
    .filter((r, i) => i === 0 || r.length > 12)
    .map((ring) => {
      let prev = [0, 0];
      return [...ring, ring[0]].flatMap(([lat, lng]) => {
        const p = [e4(lat), e4(lng)];
        const d = [p[0] - prev[0], p[1] - prev[1]];
        prev = p;
        return d;
      });
    }),
]);

const hotRows = (map: Map<string, Hot>): HotSpotRow[] =>
  [...map]
    .filter(([, h]) => h.high >= MIN_HOT_WEIGHT && (100 * h.high) / h.total >= MIN_HOT_SHARE)
    .sort(([, a], [, b]) => b.high - a.high)
    .map(([code, h]) => [
      communeName.get(code)!,
      Math.round((h.lat / h.high) * 1e4) / 1e4,
      Math.round((h.lng / h.high) * 1e4) / 1e4,
      (100 * h.top) / h.total >= MIN_HOT_SHARE ? 4 : 3,
      h.high,
    ]);

const out: OverviewFile = {
  levels: Object.fromEntries(
    AREA_KINDS.map((k) => [
      k,
      Object.fromEntries([...stats[k]].sort().map(([code, [d, n]]) => [code, [d.level, n.level, d.highShare, n.highShare] as AreaLevels])),
    ]),
  ) as OverviewFile["levels"],
  districts,
  hotSpots: { day: hotRows(hot[0]), night: hotRows(hot[1]) },
};
const gz = gzipSync(JSON.stringify(out), { level: 9 });
writeFileSync(new URL("../../data/france/apercu.json.gz", import.meta.url), gz);

const pct = (xs: number[]) => xs.map((x) => `${((100 * x) / share.known).toFixed(1)} %`).join(" · ");
console.log(AREA_KINDS.map((k) => `${k} : ${stats[k].size}`).join(", "), `; ${districts.length} arrondissements ; ${(gz.length / 1000).toFixed(0)} ko`);
console.log(`Sans données : ${((100 * share.unknown) / (share.known + share.unknown)).toFixed(1)} % de l'activité`);
console.log(`Niveaux 0 à 4, jour : ${pct(share.levels[0])}\nNiveaux 0 à 4, nuit : ${pct(share.levels[1])}`);
for (const k of AREA_KINDS) console.log(k, "nuit, nombre par niveau (-1 à 4) :", [-1, 0, 1, 2, 3, 4].map((l) => Object.values(out.levels[k]).filter((x) => x[1] === l).length).join(" "));
console.log("Villes signalées :", out.hotSpots.day.length, "le jour,", out.hotSpots.night.length, "la nuit :", out.hotSpots.night.slice(0, 15).map((h) => `${h[0]} (${h[3]})`).join(", "));
