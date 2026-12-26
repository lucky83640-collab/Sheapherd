/**
 * Vérification automatique des trajets : tire au hasard des départs et des arrivées dans une liste de communes,
 * calcule les trajets de jour et de nuit, et contrôle chacun d'eux. Voir docs/VERIFICATION-TRAJETS.md.
 *
 * Usage : [GRAINE=1] RUES_DIR=… npx tsx scripts/verifier-trajets.ts <communes.json> <sortie> [part] [parts]
 *   communes.json : [{ code, nom, population, trajets }] ; sortie : préfixe des fichiers produits.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  EDGE_CLOSED_AT_NIGHT,
  LIT_UNKNOWN,
  LIT_YES,
  WALK_SPEED_M_PER_MIN,
  distanceMeters,
  edgeGeometry,
  edgeRisk,
  type LatLng,
  type NavGraph,
  type PlannedRoute,
} from "@sheapherd/core";
import { StreetNetwork } from "../src/navigation/streets.js";
import { VigilanceGrid } from "../src/vigilance/grid.js";

interface City { code: string; nom: string; population: number; trajets: number }
const [citiesFile, out, part = "0", parts = "1"] = process.argv.slice(2);
const deptOf = (code: string) => (/^97|^98/.test(code) ? code.slice(0, 3) : code.slice(0, 2));
const all = JSON.parse(readFileSync(citiesFile, "utf8")) as City[];
// Répartition par département entière, pour ne pas recharger sans cesse les mêmes données ; les plus lourds d'abord.
const load = new Map<string, number>();
for (const c of all) load.set(deptOf(c.code), (load.get(deptOf(c.code)) ?? 0) + c.trajets);
const bins = Array.from({ length: +parts }, () => ({ total: 0, depts: new Set<string>() }));
for (const [d, n] of [...load].sort((a, b) => b[1] - a[1])) {
  const bin = bins.reduce((a, b) => (b.total < a.total ? b : a));
  bin.depts.add(d);
  bin.total += n;
}
const cities = all.filter((c) => bins[+part].depts.has(deptOf(c.code))).sort((a, b) => deptOf(a.code).localeCompare(deptOf(b.code)));

/** Tirage reproductible. */
let seed = Number(process.env.GRAINE ?? 20261226);
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const vigilance = new VigilanceGrid();
const streets = StreetNetwork.load(vigilance, [])!;

/** Cellules habitées ou actives de chaque commune : les points de départ et d'arrivée y sont tirés. */
function placesByCommune(dept: string) {
  if (!vigilance.departments.includes(dept)) return new Map<string, { cells: string[]; weights: number[] }>();
  const d = vigilance.department(dept);
  const map = new Map<string, { cells: string[]; weights: number[] }>();
  for (const [h3, place] of d.places) {
    const code = d.locate(h3)?.area.code;
    if (!code) continue;
    const key = /^132\d\d$/.test(code) ? "13055" : /^751\d\d$/.test(code) ? "75056" : /^6938\d$/.test(code) ? "69123" : code;
    let l = map.get(key);
    if (!l) map.set(key, (l = { cells: [], weights: [] }));
    l.cells.push(h3);
    l.weights.push(Math.sqrt(1 + place.establishments));
  }
  return map;
}

const segments = new Set<string>();
const failures: Record<string, unknown>[] = [];
const report: Record<string, unknown>[] = [];
const samples: Record<string, unknown>[] = [];
const outside: Record<string, unknown>[] = [];
const { cellToLatLng } = await import("h3-js");

const exposure = (g: NavGraph, r: PlannedRoute, night: boolean) =>
  r.parts.reduce((s, p) => s + g.edgeLength[p.edge] * Math.abs(p.t1 - p.t0) * edgeRisk(g, p.edge, night), 0);
const maxRisk = (g: NavGraph, r: PlannedRoute, night: boolean) =>
  r.parts.reduce((s, p) => (g.edgeLength[p.edge] * Math.abs(p.t1 - p.t0) >= 20 ? Math.max(s, edgeRisk(g, p.edge, night)) : s), 0);

/** Contrôles d'un trajet ; renvoie la liste des défauts. */
function check(g: NavGraph, r: PlannedRoute, from: LatLng, to: LatLng, night: boolean): string[] {
  const bad: string[] = [];
  const direct = distanceMeters(from, to);
  const first = r.positions[0];
  const last = r.positions.at(-1)!;
  if (distanceMeters(from, first) > 300) bad.push("départ éloigné");
  if (distanceMeters(to, last) > 300) bad.push("arrivée éloignée");
  // Continuité : chaque tronçon commence au carrefour où finit le précédent.
  const endNode = (p: { edge: number }, t: number) => (t === 0 ? g.edgeFrom[p.edge] : t === 1 ? g.edgeTo[p.edge] : -1);
  for (let i = 1; i < r.parts.length; i++) {
    const a = endNode(r.parts[i - 1], r.parts[i - 1].t1);
    const b = endNode(r.parts[i], r.parts[i].t0);
    if (a !== b && a >= 0 && b >= 0 && distanceMeters({ lat: g.nodeLat[a], lng: g.nodeLng[a] }, { lat: g.nodeLat[b], lng: g.nodeLng[b] }) > 2) bad.push("tracé discontinu");
  }
  // Longueur annoncée = longueur du tracé dessiné.
  let drawn = 0;
  for (let i = 1; i < r.positions.length; i++) drawn += distanceMeters(r.positions[i - 1], r.positions[i]);
  if (Math.abs(drawn - r.lengthMeters) > 10 + 0.02 * drawn) bad.push("longueur annoncée ≠ tracé");
  if (r.lengthMeters < distanceMeters(first, last) - 5) bad.push("plus court que le vol d'oiseau");
  if (Math.abs(r.durationMinutes - Math.max(1, r.lengthMeters / WALK_SPEED_M_PER_MIN)) > 0.51) bad.push("durée fausse");
  if (r.profiles.includes("rapide") && direct > 300 && r.lengthMeters > 3 * direct + 500) bad.push("détour invraisemblable");
  if (r.steps.at(-1)?.type !== "arrivee" || r.steps[0]?.type !== "depart") bad.push("indications incomplètes");
  for (const p of r.parts) {
    if (night && g.edgeFlags![p.edge] & EDGE_CLOSED_AT_NIGHT) bad.push("passage fermé la nuit");
  }
  let lit = 0, unknown = 0, len = 0;
  for (const p of r.parts) {
    const l = g.edgeLength[p.edge] * Math.abs(p.t1 - p.t0);
    len += l;
    if (g.edgeLit[p.edge] === LIT_YES) lit += l;
    if (g.edgeLit[p.edge] === LIT_UNKNOWN) unknown += l;
  }
  if (len > 0 && (Math.abs(lit / len - r.litShare) > 0.01 || Math.abs(unknown / len - r.litUnknownShare) > 0.01)) bad.push("éclairage mal annoncé");
  return [...new Set(bad)];
}

let dept = "";
let places = new Map<string, { cells: string[]; weights: number[] }>();
const started = Date.now();
for (const city of cities) {
  if (deptOf(city.code) !== dept) {
    dept = deptOf(city.code);
    places = placesByCommune(dept);
  }
  const p = places.get(city.code);
  const row = { code: city.code, nom: city.nom, population: city.population, demandes: 0, trajets: 0, sansTrajet: 0, horsZone: 0, defauts: 0,
    km: 0, detour: 0, eclaireNuit: 0, eclairageInconnu: 0, vigilanceInconnue: 0, exposition: 0, distincts: 0, pireTroncon: 0, ms: 0, msMax: 0 };
  report.push(row);
  if (!p) { (row as Record<string, unknown>).erreur = "commune sans lieux connus"; continue; }
  const total = p.weights.reduce((a, b) => a + b, 0);
  const point = (): LatLng => {
    let x = random() * total, i = 0;
    while (i < p.cells.length - 1 && (x -= p.weights[i]) > 0) i++;
    const [lat, lng] = cellToLatLng(p.cells[i]);
    return { lat: lat + (random() - 0.5) * 0.003, lng: lng + (random() - 0.5) * 0.004 };
  };
  let nights = 0;
  for (let k = 0; k < city.trajets; k++) {
    const from = point();
    let to = point();
    for (let n = 0; n < 60; n++) { const d = distanceMeters(from, to); if (d >= 250 && d <= 5000) break; to = point(); }
    for (const night of [false, true]) {
      row.demandes++;
      const t0 = performance.now();
      const plan = streets.plan(from, to, night);
      const ms = performance.now() - t0;
      row.ms += ms;
      row.msMax = Math.max(row.msMax, ms);
      const where = { commune: city.nom, code: city.code, from, to, night };
      if ("error" in plan) {
        if (plan.error === "aucun_trajet") { row.sansTrajet++; failures.push({ ...where, defauts: ["aucun trajet"] }); }
        else { row.horsZone++; outside.push({ ...where, raison: plan.error }); }
        continue;
      }
      row.trajets++;
      const { routes, graph: g } = plan;
      const bad = routes.flatMap((r) => check(g, r, from, to, night).map((b) => `${r.label} : ${b}`));
      const fast = routes[0];
      const safe = routes.find((r) => r.profiles.includes("recommande"));
      if (!safe) bad.push("pas de trajet recommandé");
      else {
        const [ef, es] = [exposure(g, fast, night), exposure(g, safe, night)];
        if (es > ef * 1.0001 + 0.5) bad.push(`recommandé plus exposé que le plus rapide (${es.toFixed(0)} > ${ef.toFixed(0)})`);
        if (safe.lengthMeters < fast.lengthMeters - 2) bad.push("le plus rapide n'est pas le plus court");
        row.exposition += ef > 0 ? es / ef : 1;
        if (safe !== fast) row.distincts++;
        if (maxRisk(g, safe, night) > maxRisk(g, fast, night) + 0.01) row.pireTroncon++;
        if (night) { nights++; row.eclaireNuit += safe.litShare; row.eclairageInconnu += safe.litUnknownShare; }
        const vu = safe.parts.reduce((s, q) => s + (g.edgeVigilanceDay[q.edge] === 255 ? g.edgeLength[q.edge] * Math.abs(q.t1 - q.t0) : 0), 0);
        row.vigilanceInconnue += safe.lengthMeters > 0 ? Math.min(1, vu / safe.lengthMeters) : 0;
      }
      row.km += fast.lengthMeters / 1000;
      row.detour += fast.lengthMeters / Math.max(1, distanceMeters(from, to));
      if (bad.length) { row.defauts++; failures.push({ ...where, metres: fast.lengthMeters, direct: Math.round(distanceMeters(from, to)), defauts: bad }); }
      for (const r of routes) for (const q of r.parts) {
        const geom = edgeGeometry(g, q.edge);
        for (let i = 1; i < geom.length; i++) {
          const a = `${Math.round(geom[i - 1].lat * 1e5)},${Math.round(geom[i - 1].lng * 1e5)}`;
          const b = `${Math.round(geom[i].lat * 1e5)},${Math.round(geom[i].lng * 1e5)}`;
          if (a !== b) segments.add(a < b ? `${a},${b}` : `${b},${a}`);
        }
      }
      if (!night && k < 20) samples.push({ ...where, metres: fast.lengthMeters });
    }
  }
  const n = Math.max(1, row.trajets);
  for (const k of ["detour", "vigilanceInconnue", "exposition"] as const) row[k] = +(row[k] / n).toFixed(3);
  for (const k of ["eclaireNuit", "eclairageInconnu"] as const) row[k] = +(row[k] / Math.max(1, nights)).toFixed(3);
  row.km = Math.round(row.km);
  row.ms = Math.round(row.ms / Math.max(1, row.demandes));
  row.msMax = Math.round(row.msMax);
}
writeFileSync(`${out}-${part}.json`, JSON.stringify({ report, failures, outside, samples }));
writeFileSync(`${out}-${part}.segments`, [...segments].join("\n") + "\n");
const sum = (k: string) => report.reduce((s, r) => s + ((r[k] as number) ?? 0), 0);
console.log(`part ${part} : ${cities.length} communes, ${sum("demandes")} demandes, ${sum("trajets")} calculées, ${sum("sansTrajet")} sans trajet, ${sum("horsZone")} hors zone, ${sum("defauts")} avec défaut, ${Math.round((Date.now() - started) / 1000)} s`);
