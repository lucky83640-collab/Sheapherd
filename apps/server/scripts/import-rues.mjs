#!/usr/bin/env node
/**
 * Construit le réseau de rues piéton (rues.bin + rues.json) à partir d'OpenStreetMap, découpé en tuiles de
 * 0,05° que le serveur charge à la demande. Voir docs/NAVIGATION.md pour la préparation des extraits.
 *
 * Usage : node --max-old-space-size=12000 scripts/import-rues.mjs --out <dossier> --date AAAA-MM-JJ \
 *           [--zone "Marseille"] [--bbox sud,ouest,nord,est] [--lampadaires lampadaires.csv] <extrait.osm.pbf> ...
 * --lampadaires : inventaires publics rassemblés par france/eclairage.py, ajoutés aux lampadaires d'OpenStreetMap.
 * Les extraits doivent porter les coordonnées sur les voies (osmium add-locations-to-ways). Nécessite osmium-tool.
 *
 * Licence : données © les contributeurs d'OpenStreetMap, ODbL. Les fichiers produits restent sous ODbL. Les
 * signalements Sheapherd n'y sont JAMAIS fusionnés, pour ne pas tomber sous le partage à l'identique.
 */
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";
import { brotliCompressSync, constants } from "node:zlib";
import { latLngToCell } from "h3-js";

// ---------- Arguments ----------
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const outDir = option("out");
const date = option("date");
const zone = option("zone") ?? "la France";
const lampsFile = option("lampadaires");
const bbox = option("bbox")?.split(",").map(Number) ?? null;
if (!outDir || !date || args.length === 0) {
  console.error("Usage : node scripts/import-rues.mjs --out <dossier> --date AAAA-MM-JJ [--zone Marseille] [--bbox s,o,n,e] [--lampadaires f.csv] <extrait.osm.pbf> ...");
  process.exit(1);
}
const started = Date.now();
const log = (...x) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s]`, ...x);

// ---------- Règles d'accès pour un piéton ----------
export const CLASSES = [
  "primary", "secondary", "tertiary", "pedestrian", "residential", "living_street",
  "unclassified", "service", "footway", "cycleway", "steps", "path", "track", "trunk",
];
const CLASS_INDEX = new Map(CLASSES.flatMap((c, i) => [[c, i], [`${c}_link`, i]]));
/** Voies qui ne sont pas des rues ouvertes à tous par nature : une cour d'école ou un parc fermé les ferme aussi. */
const MINOR = new Set(["pedestrian", "service", "footway", "cycleway", "steps", "path", "track"]);
const FOOT_OK = new Set(["yes", "designated", "permissive", "public", "official"]);
// « use_sidepath » impose de marcher sur le trottoir voisin : la rue reste praticable.
const FOOT_NO = new Set(["no", "private", "discouraged", "customers", "permit"]);
const ACCESS_NO = new Set(["no", "private", "customers", "permit", "residents", "employees", "military", "delivery", "staff", "restricted"]);
const HARD_TRAILS = new Set(["demanding_mountain_hiking", "alpine_hiking", "demanding_alpine_hiking", "difficult_alpine_hiking"]);
const hasSidewalk = (t) =>
  ["both", "left", "right", "yes", "separate"].includes(t.sidewalk) ||
  ["yes", "separate"].some((v) => t["sidewalk:both"] === v || t["sidewalk:left"] === v || t["sidewalk:right"] === v);

/** Un passage plus court que cela sous une voie ferrée ou une route se fait à pied, même sans trottoir indiqué. */
const SHORT_TUNNEL_M = 150;
/**
 * Beaucoup de vraies rues (« Chemin de la Vieille Chaussée », « Rue Gabriel Dupont ») sont saisies comme allées de maison dans
 * OpenStreetMap. Une allée qui porte un nom de rue, sans la mention « privé », est traitée comme une rue.
 */
const STREET_NAME = /^((grande?|petite?|vieux|vieille|ancien|ancienne|haute?|basse?)[ -])?(grand['’]?rue|rue|ruelle|chemin|impasse|all[ée]es?|route|avenue|boulevard|place|placette|sentier|sente|venelle|traverse|passage|cours|quai|square|mont[ée]e|voie|esplanade|promenade|rond-point)(?![\p{L}])/iu;
const isNamedStreet = (name) => name !== undefined && STREET_NAME.test(name) && !/priv[ée]|de service/i.test(name);
/** true si un piéton a le droit de passer et peut le faire raisonnablement. `meters` : longueur de la voie. */
function walkable(t, meters) {
  const cls = CLASS_INDEX.get(t.highway);
  if (cls === undefined) return false;
  const footOk = FOOT_OK.has(t.foot);
  if (FOOT_NO.has(t.foot)) return false;
  if (!footOk && ACCESS_NO.has(t.access)) return false;
  if (t.motorroad === "yes" || t.indoor === "yes" || t.informal === "yes") return false;
  const kind = CLASSES[cls];
  // Voie express : seulement avec un trottoir ou une autorisation explicite.
  if (kind === "trunk" && !footOk && !hasSidewalk(t)) return false;
  // Piste cyclable : seulement si les piétons y sont admis.
  if (kind === "cycleway" && !footOk) return false;
  // Allée privée de maison, service au volant, accès pompiers : pas un passage public sauf mention contraire.
  if (["driveway", "drive-through", "emergency_access"].includes(t.service) && !footOk && !FOOT_OK.has(t.access) && !(t.service === "driveway" && isNamedStreet(t.name))) return false;
  // Tunnel routier sans trottoir, sauf court passage sous une voie ferrée ou une route.
  if (t.tunnel && t.tunnel !== "no" && t.tunnel !== "building_passage" && cls <= 2 && meters() > SHORT_TUNNEL_M && !footOk && !hasSidewalk(t)) return false;
  if (HARD_TRAILS.has(t.sac_scale) || ["no", "horrible"].includes(t.trail_visibility)) return false;
  return true;
}
/** Barrières qui arrêtent un piéton quand elles sont privées ou verrouillées (pas les plots, chicanes ou barres de hauteur). */
const STOPS_WALKERS = new Set(["gate", "sliding_gate", "swing_gate", "lift_gate", "wicket_gate", "kissing_gate", "hampshire_gate", "door", "turnstile", "full-height_turnstile", "fence", "wall", "entrance", "yes"]);
const openAllDay = (hours) => /^\s*24\/7\s*$/.test(hours) || /00:00-24:00/.test(hours);
const conditionalNo = (v) => v !== undefined && /\b(no|private)\s*@/.test(v);

const LIT_NO = 0, LIT_YES = 1, LIT_UNKNOWN = 2;
const FAST_ROAD = 4, CLOSED_AT_NIGHT = 8, IN_PARK = 16;
/** Pont, tunnel ou autre niveau : sert seulement au contrôle ci-dessous, non écrit. */
const OTHER_LEVEL = 32;
/** Trottoir ou passage piéton : public même le long d'une école ou d'un parc. Non écrit. */
const SIDEWALK = 64;
/** Densité de lampadaires, écrite dans les bits 5 à 7 : 0 non mesurée, puis une marche tous les 1,5 pour 100 m, jusqu'à 7 (au moins 9). */
const LAMP_LEVEL_SHIFT = 5;
const WRITTEN_FLAGS = 31;
const litOf = (v) =>
  v === undefined || v === "" ? LIT_UNKNOWN : ["no", "disused"].includes(v) ? LIT_NO : ["yes", "24/7", "automatic", "sunset-sunrise"].includes(v) ? LIT_YES : LIT_UNKNOWN;
/** Route rapide (70 km/h ou plus) sans trottoir : légale à pied, mais dangereuse. */
function fastRoad(t) {
  if (hasSidewalk(t)) return false;
  const v = t.maxspeed ?? "";
  return Number.parseInt(v, 10) >= 70 || /:(rural|trunk)$/.test(v);
}

const RAD = Math.PI / 180e5;
function dist(la1, ln1, la2, ln2) {
  const h = Math.sin(((la2 - la1) * RAD) / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(((ln2 - ln1) * RAD) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

// ---------- Tableaux extensibles ----------
class Grow {
  constructor(Type, capacity = 1 << 20) {
    this.a = new Type(capacity);
    this.n = 0;
  }
  push(x) {
    if (this.n === this.a.length) {
      const b = new this.a.constructor(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = x;
  }
}

/** Table de hachage identifiant OSM → numéro (adressage ouvert, clés en Float64). */
class IdMap {
  constructor(bits) {
    this.mask = 2 ** bits - 1;
    this.keys = new Float64Array(2 ** bits);
    this.values = new Int32Array(2 ** bits);
    this.size = 0;
  }
  slot(id) {
    let h = Math.imul((id % 4294967296) | 0, 0x9e3779b1) ^ Math.imul((id / 4294967296) | 0, 0x85ebca6b);
    h ^= h >>> 15;
    let i = h & this.mask;
    while (this.keys[i] !== 0 && this.keys[i] !== id) i = (i + 1) & this.mask;
    return i;
  }
  get(id) {
    const i = this.slot(id);
    return this.keys[i] === id ? this.values[i] : -1;
  }
  add(id) {
    const i = this.slot(id);
    if (this.keys[i] === id) return this.values[i];
    if (this.size > this.mask * 0.8) return this.grow(id);
    this.keys[i] = id;
    return (this.values[i] = this.size++);
  }
  grow(id) {
    const { keys, values } = this;
    this.mask = this.mask * 2 + 1;
    this.keys = new Float64Array(this.mask + 1);
    this.values = new Int32Array(this.mask + 1);
    for (let k = 0; k < keys.length; k++) {
      if (keys[k] === 0) continue;
      const i = this.slot(keys[k]);
      this.keys[i] = keys[k];
      this.values[i] = values[k];
    }
    return this.add(id);
  }
}

// ---------- Lecture (format texte OPL d'osmium) ----------
const unescape = (s) => (s.includes("%") ? s.replace(/%([0-9a-f]+)%/g, (_, h) => String.fromCodePoint(Number.parseInt(h, 16))) : s);
function parseTags(s) {
  const t = {};
  if (s) for (const kv of s.split(",")) {
    const i = kv.indexOf("=");
    t[unescape(kv.slice(0, i))] = unescape(kv.slice(i + 1));
  }
  return t;
}
async function read(types, onLine) {
  for (const file of args) {
    const p = spawn("osmium", ["cat", "--no-progress", "-f", "opl,add_metadata=false,locations_on_ways=true", ...types.flatMap((t) => ["-t", t]), file], { stdio: ["ignore", "pipe", "inherit"] });
    const code = new Promise((r) => p.on("close", r));
    for await (const line of createInterface({ input: p.stdout, crlfDelay: Infinity })) onLine(line);
    if ((await code) !== 0) throw new Error(`osmium a échoué sur ${file}`);
  }
}
const field = (line, letter) => {
  const i = line.indexOf(` ${letter}`);
  if (i < 0) return "";
  const j = line.indexOf(" ", i + 2);
  return line.slice(i + 2, j < 0 ? undefined : j);
};
const inBbox = (lat, lng) => !bbox || (lat >= bbox[0] && lat <= bbox[2] && lng >= bbox[1] && lng <= bbox[3]);
const e5 = (x) => Math.round(x * 1e5);

// Points : caméras de voie publique, lampadaires, barrières infranchissables.
const cameras = []; // [lat, lng] en 1e-5 degré
const lampsLat = new Grow(Int32Array), lampsLng = new Grow(Int32Array);
const blockedIds = new Set();
// Surfaces : 0 = fermée à tous, 1 = fermée la nuit, 2 = parc sans horaires connus.
const areaRules = [];
const areaMembers = new Map(); // voie → règles des relations qui l'utilisent
function areaRule(t) {
  if (t.leisure === "park" || t.leisure === "garden") {
    if (!FOOT_OK.has(t.foot) && ACCESS_NO.has(t.access)) return 0;
    return t.opening_hours === undefined ? 2 : openAllDay(t.opening_hours) ? -1 : 1;
  }
  if (t.landuse === "cemetery" || t.amenity === "grave_yard") return t.opening_hours && openAllDay(t.opening_hours) ? -1 : 1;
  if (t.landuse === "military" || ["school", "kindergarten", "prison", "college"].includes(t.amenity)) return FOOT_OK.has(t.access) ? -1 : 0;
  return -1;
}
await read(["node", "relation"], (line) => {
  const t = parseTags(field(line, "T"));
  if (line[0] === "r") {
    const rule = areaRule(t);
    if (rule < 0) return;
    const rel = { rule, rings: [] };
    for (const m of field(line, "M").split(",")) {
      const w = /^w(\d+)@(.*)$/.exec(m);
      if (w && w[2] !== "inner") areaMembers.set(+w[1], [...(areaMembers.get(+w[1]) ?? []), rel]);
    }
    areaRules.push(rel);
    return;
  }
  const lat = +field(line, "y"), lng = +field(line, "x");
  if (!inBbox(lat, lng)) return;
  if (t.man_made === "surveillance") {
    // Vidéoprotection de la voie publique seulement (ni lecteurs de plaques, ni intérieur des commerces).
    if (t.surveillance === "public" && t["surveillance:type"] !== "ALPR") cameras.push([e5(lat), e5(lng)]);
  } else if (t.highway === "street_lamp") {
    lampsLat.push(e5(lat));
    lampsLng.push(e5(lng));
  }
  if (STOPS_WALKERS.has(t.barrier) && !FOOT_OK.has(t.foot) && (FOOT_NO.has(t.foot) || ACCESS_NO.has(t.access) || (t.locked === "yes" && !t.foot))) {
    blockedIds.add(+line.slice(1, line.indexOf(" ")));
  }
});
log(`${cameras.length} caméras, ${lampsLat.n} lampadaires, ${blockedIds.size} barrières fermées, ${areaRules.length} relations de surfaces`);

// Inventaires des villes. Un lampadaire d'OpenStreetMap à moins de 12 m d'un point d'inventaire est le même : on ne le compte qu'une fois.
const LAMP_CELL = 9; // résolution H3
const inventoryCells = new Map(); // cellule → [points d'inventaire, dont inventaire complet]
{
  const osm = lampsLat.n;
  const osmLat = lampsLat.a.slice(0, osm), osmLng = lampsLng.a.slice(0, osm);
  lampsLat.n = lampsLng.n = 0;
  const near = new Map();
  for (const line of lampsFile ? readFileSync(lampsFile, "utf8").split("\n") : []) {
    if (!line) continue;
    const [lat, lng, complete] = line.split(";").map(Number);
    if (!inBbox(lat, lng)) continue;
    const la = e5(lat), ln = e5(lng), k = Math.floor(la / 20) * 1e6 + Math.floor(ln / 20);
    lampsLat.push(la);
    lampsLng.push(ln);
    if (near.has(k)) near.get(k).push(la, ln); else near.set(k, [la, ln]);
    const cell = latLngToCell(lat, lng, LAMP_CELL), c = inventoryCells.get(cell) ?? [0, 0];
    c[0]++;
    c[1] += complete;
    inventoryCells.set(cell, c);
  }
  const inventory = lampsLat.n;
  for (let i = 0; i < osm; i++) {
    const la = osmLat[i], ln = osmLng[i], y = Math.floor(la / 20), x = Math.floor(ln / 20);
    let known = false;
    for (let a = -1; a <= 1 && !known; a++) for (let b = -1; b <= 1 && !known; b++) {
      const l = near.get((y + a) * 1e6 + x + b) ?? [];
      for (let j = 0; j < l.length && !known; j += 2) known = dist(la, ln, l[j], l[j + 1]) <= 12;
    }
    if (!known) { lampsLat.push(la); lampsLng.push(ln); }
  }
  log(`${inventory} lampadaires d'inventaires, ${osm - (lampsLat.n - inventory)} doublons d'OpenStreetMap retirés, ${lampsLat.n} en tout`);
}

const ids = new IdMap(bbox ? 20 : 27);
const nodeLat = new Grow(Int32Array), nodeLng = new Grow(Int32Array);
const wayRefs = new Grow(Int32Array, 1 << 24);
const wayStart = new Grow(Float64Array), wayClass = new Grow(Uint8Array), wayFlags = new Grow(Uint8Array), wayName = new Grow(Int32Array);
const names = [];
const nameIndex = new Map();
const nameId = (n) => {
  if (!n) return -1;
  n = n.replace(/\s+/g, " ").trim();
  let i = nameIndex.get(n);
  if (i === undefined) nameIndex.set(n, (i = names.push(n) - 1));
  return i;
};
const areas = []; // { rule, ring: Float64Array [lat, lng...] en 1e-5, boîte }
function addArea(rule, ring) {
  let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    s = Math.min(s, ring[i]); n = Math.max(n, ring[i]);
    w = Math.min(w, ring[i + 1]); e = Math.max(e, ring[i + 1]);
  }
  areas.push({ rule, ring, s, n, w, e });
}
/** Nœuds de la voie : [id, lat, lng] ou null pour un nœud hors de l'extrait. */
function parseNodes(s) {
  const out = [];
  for (const part of s.split(",")) {
    const x = part.indexOf("x"), y = part.indexOf("y");
    out.push(x < 0 || y <= x + 1 ? null : [+part.slice(1, x), e5(+part.slice(y + 1)), e5(+part.slice(x + 1, y))]);
  }
  return out;
}
let ways = 0, refused = 0;
await read(["way"], (line) => {
  const t = parseTags(field(line, "T"));
  const isRoad = t.highway !== undefined;
  const members = areaMembers.get(+line.slice(1, line.indexOf(" ")));
  let nodes = null;
  const parsed = () => (nodes ??= parseNodes(field(line, "N")));
  const meters = () => parsed().reduce((s, q, i, l) => (i > 0 && q && l[i - 1] ? s + dist(l[i - 1][1], l[i - 1][2], q[1], q[2]) : s), 0);
  const ok = isRoad && walkable(t, meters);
  if (isRoad && !ok) refused++;
  const rule = isRoad ? -1 : areaRule(t);
  if (!ok && rule < 0 && !members) return;
  parsed();
  const ring = () => nodes.filter(Boolean).flatMap(([, la, ln]) => [la, ln]);
  if (members) for (const rel of members) rel.rings.push(ring());
  if (rule >= 0 && nodes.length > 3) addArea(rule, ring());
  if (!ok) return;
  ways++;
  let flags = litOf(t.lit);
  const cls = CLASS_INDEX.get(t.highway);
  if (fastRoad(t) && !MINOR.has(CLASSES[cls])) flags |= FAST_ROAD;
  if ((t.opening_hours && !openAllDay(t.opening_hours)) || conditionalNo(t["foot:conditional"]) || (MINOR.has(CLASSES[cls]) && !FOOT_OK.has(t.foot) && conditionalNo(t["access:conditional"]))) flags |= CLOSED_AT_NIGHT;
  if ((t.bridge && t.bridge !== "no") || (t.tunnel && t.tunnel !== "no") || (t.layer && t.layer !== "0") || (t.covered && t.covered !== "no")) flags |= OTHER_LEVEL;
  if (["sidewalk", "crossing", "traffic_island"].includes(t.footway)) flags |= SIDEWALK;
  const name = nameId(t.name);
  let open = false;
  for (const nd of nodes) {
    if (!nd || !inBbox(nd[1] / 1e5, nd[2] / 1e5)) {
      open = false;
      continue;
    }
    if (!open) {
      wayStart.push(wayRefs.n); wayClass.push(cls); wayFlags.push(flags); wayName.push(name);
      open = true;
    }
    const before = ids.size;
    const i = ids.add(nd[0]);
    if (ids.size > before) { nodeLat.push(nd[1]); nodeLng.push(nd[2]); }
    wayRefs.push(i);
  }
});
wayStart.push(wayRefs.n);
// Contours de relations : on recolle les morceaux bout à bout.
for (const rel of areaRules) {
  const parts = rel.rings.filter((r) => r.length >= 4);
  while (parts.length) {
    const ring = parts.pop();
    for (let joined = true; joined; ) {
      joined = false;
      const [la, ln] = ring.slice(-2);
      if (ring.length > 4 && la === ring[0] && ln === ring[1]) break;
      const k = parts.findIndex((p) => (p[0] === la && p[1] === ln) || (p.at(-2) === la && p.at(-1) === ln));
      if (k >= 0) {
        const [p] = parts.splice(k, 1);
        const same = p[0] === la && p[1] === ln;
        for (let i = 1; i < p.length / 2; i++) {
          const j = same ? i : p.length / 2 - 1 - i;
          ring.push(p[2 * j], p[2 * j + 1]);
        }
        joined = true;
      }
    }
    if (ring.length >= 8) addArea(rel.rule, ring);
  }
}
const N = ids.size, W = wayClass.n;
log(`${ways} voies ouvertes aux piétons, ${refused} écartées, ${N} nœuds, ${areas.length} surfaces, ${names.length} noms`);

// ---------- Découpage en tronçons ----------
const uses = new Uint8Array(N);
for (let w = 0; w < W; w++) {
  const s = wayStart.a[w], e = wayStart.a[w + 1];
  for (let i = s; i < e; i++) {
    const v = wayRefs.a[i];
    uses[v] = Math.min(3, uses[v] + (i === s || i === e - 1 ? 2 : 1));
  }
}
const blocked = new Uint8Array(N);
for (const id of blockedIds) {
  const i = ids.get(id);
  if (i >= 0) blocked[i] = 1;
}
ids.keys = ids.values = null;

const vertexOf = new Int32Array(N).fill(-1);
const vNode = new Grow(Int32Array);
const vertex = (node) => {
  // Une barrière fermée ne relie rien : chaque voie s'y termine en impasse.
  if (blocked[node]) { vNode.push(node); return vNode.n - 1; }
  if (vertexOf[node] < 0) { vertexOf[node] = vNode.n; vNode.push(node); }
  return vertexOf[node];
};
const eWay = new Grow(Int32Array), eStart = new Grow(Float64Array), eEnd = new Grow(Float64Array), eA = new Grow(Int32Array), eB = new Grow(Int32Array), eLen = new Grow(Float32Array);
for (let w = 0; w < W; w++) {
  const s = wayStart.a[w], end = wayStart.a[w + 1];
  let from = s, len = 0;
  for (let i = s + 1; i < end; i++) {
    const p = wayRefs.a[i - 1], q = wayRefs.a[i];
    len += dist(nodeLat.a[p], nodeLng.a[p], nodeLat.a[q], nodeLng.a[q]);
    // Boucle sur elle-même : coupée au milieu, pour garder deux tronçons distincts.
    if (i < end - 1 && uses[q] < 2 && !blocked[q] && !(wayRefs.a[from] === wayRefs.a[end - 1] && i === (from + end - 1) >> 1)) continue;
    if (len > 0) {
      eWay.push(w); eStart.push(from); eEnd.push(i); eA.push(vertex(wayRefs.a[from])); eB.push(vertex(q)); eLen.push(len);
    }
    from = i;
    len = 0;
  }
}
const E = eWay.n, V = vNode.n;
log(`${V} sommets, ${E} tronçons`);

// ---------- Chemins mal dessinés ----------
// Quelques sentiers d'OpenStreetMap filent en ligne droite à travers les immeubles (point déplacé par erreur). On écarte un
// chemin dont un segment de plus de 120 m coupe au moins deux rues sans carrefour ni pont, ou qui part à plus de 200 m et
// revient aussitôt sur ses pas.
const wrong = new Uint8Array(E);
{
  const CELL = 200; // environ 220 m
  const suspects = []; // [tronçon, lat1, lng1, lat2, lng2]
  const cells = new Map();
  const each = (a, b, c, d, f) => {
    for (let y = Math.floor(Math.min(a, c) / CELL); y <= Math.floor(Math.max(a, c) / CELL); y++)
      for (let x = Math.floor(Math.min(b, d) / CELL); x <= Math.floor(Math.max(b, d) / CELL); x++) f(y * 1e6 + x);
  };
  let spikes = 0;
  for (let e = 0; e < E; e++) {
    const w = eWay.a[e];
    if (!["path", "footway", "steps", "pedestrian"].includes(CLASSES[wayClass.a[w]]) || eLen.a[e] < 120 || wayFlags.a[w] & OTHER_LEVEL) continue;
    let before = null;
    for (let i = eStart.a[e]; i < eEnd.a[e]; i++) {
      const p = wayRefs.a[i], q = wayRefs.a[i + 1];
      const s = [nodeLat.a[p], nodeLng.a[p], nodeLat.a[q], nodeLng.a[q]];
      const d = dist(...s);
      if (d > 120) {
        const k = suspects.push([e, ...s]) - 1;
        each(...s, (key) => { const l = cells.get(key); if (l) l.push(k); else cells.set(key, [k]); });
      }
      if (before && d > 200 && before.d > 200) {
        const c = Math.cos(s[0] * RAD);
        const [ux, uy, vx, vy] = [(before.s[3] - before.s[1]) * c, before.s[2] - before.s[0], (s[3] - s[1]) * c, s[2] - s[0]];
        if ((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy)) < -0.9) { wrong[e] = 1; spikes++; }
      }
      before = { d, s };
    }
  }
  const crossings = suspects.map(() => new Set());
  const side = (a, b, c, d, y, x) => Math.sign((c - a) * (x - b) - (d - b) * (y - a));
  for (let e = 0; e < E; e++) {
    const w = eWay.a[e];
    if (MINOR.has(CLASSES[wayClass.a[w]]) || wayFlags.a[w] & OTHER_LEVEL) continue;
    for (let i = eStart.a[e]; i < eEnd.a[e]; i++) {
      const p = wayRefs.a[i], q = wayRefs.a[i + 1];
      const [a, b, c, d] = [nodeLat.a[p], nodeLng.a[p], nodeLat.a[q], nodeLng.a[q]];
      each(a, b, c, d, (key) => {
        for (const k of cells.get(key) ?? []) {
          const [, y1, x1, y2, x2] = suspects[k];
          if (side(a, b, c, d, y1, x1) * side(a, b, c, d, y2, x2) < 0 && side(y1, x1, y2, x2, a, b) * side(y1, x1, y2, x2, c, d) < 0) crossings[k].add(w);
        }
      });
    }
  }
  let through = 0;
  suspects.forEach(([e], k) => { if (crossings[k].size >= 2 && !wrong[e]) { wrong[e] = 1; through++; } });
  log(`${suspects.length} longs segments droits examinés : ${through} chemins traversent des rues sans carrefour, ${spikes} allers-retours, écartés`);
}

// ---------- Surfaces fermées, parcs et cimetières ----------
const gridKey = (la, ln, size) => Math.floor(la / size) * 1e6 + Math.floor(ln / size);
const AREA_CELL = 500;
const areaGrid = new Map();
areas.forEach((a, i) => {
  for (let y = Math.floor(a.s / AREA_CELL); y <= Math.floor(a.n / AREA_CELL); y++)
    for (let x = Math.floor(a.w / AREA_CELL); x <= Math.floor(a.e / AREA_CELL); x++) {
      const k = y * 1e6 + x, l = areaGrid.get(k);
      if (l) l.push(i); else areaGrid.set(k, [i]);
    }
});
function inside(la, ln, r) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i] > la !== r[j] > la && ln < ((r[j + 1] - r[i + 1]) * (la - r[i])) / (r[j] - r[i]) + r[i + 1]) c = !c;
  return c;
}
/** Échantillon d'un tronçon : un point tous les 25 m au plus, [lat, lng, lat, lng…]. */
function sample(e) {
  const pts = [];
  for (let i = eStart.a[e]; i < eEnd.a[e]; i++) {
    const p = wayRefs.a[i], q = wayRefs.a[i + 1];
    const la = nodeLat.a[p], ln = nodeLng.a[p], lb = nodeLat.a[q], lm = nodeLng.a[q];
    const k = Math.max(1, Math.ceil(dist(la, ln, lb, lm) / 25));
    for (let j = 0; j < k; j++) pts.push(la + ((lb - la) * j) / k, ln + ((lm - ln) * j) / k);
  }
  const last = wayRefs.a[eEnd.a[e]];
  pts.push(nodeLat.a[last], nodeLng.a[last]);
  return pts;
}
const eFlags = new Uint8Array(E);
let closedForAll = 0;
for (let e = 0; e < E; e++) {
  const w = eWay.a[e];
  let f = wayFlags.a[w];
  if (!wrong[e] && !(f & SIDEWALK) && MINOR.has(CLASSES[wayClass.a[w]])) {
    const pts = sample(e), half = (pts.length >> 2) * 2, la = pts[half], ln = pts[half + 1];
    for (const i of areaGrid.get(gridKey(la, ln, AREA_CELL)) ?? []) {
      const a = areas[i];
      if (la < a.s || la > a.n || ln < a.w || ln > a.e || !inside(la, ln, a.ring)) continue;
      if (a.rule === 0) wrong[e] = 1;
      else if (a.rule === 1) f |= CLOSED_AT_NIGHT;
      else f |= IN_PARK;
    }
    if (wrong[e]) closedForAll++;
  }
  eFlags[e] = f;
}
log(`${closedForAll} tronçons en surface fermée retirés`);

// ---------- Îlots isolés ----------
// Un îlot coupé du reste (cour fermée, résidence) ne doit pas capter un départ ou une arrivée. On le retire s'il est
// au milieu d'un réseau plus grand ; une vraie île, loin de tout, est gardée.
const parent = Int32Array.from({ length: V }, (_, i) => i);
const find = (x) => {
  while (parent[x] !== x) x = parent[x] = parent[parent[x]];
  return x;
};
for (let e = 0; e < E; e++) if (!wrong[e]) parent[find(eA.a[e])] = find(eB.a[e]);
const compLen = new Map();
for (let e = 0; e < E; e++) { const c = find(eA.a[e]); compLen.set(c, (compLen.get(c) ?? 0) + eLen.a[e]); }
const compVertices = new Map();
const order = [...compLen.keys()].sort((a, b) => compLen.get(b) - compLen.get(a));
const biggest = order[0];
for (let v = 0; v < V; v++) { const c = find(v); if (c !== biggest) { const l = compVertices.get(c); if (l) l.push(v); else compVertices.set(c, [v]); } }
const occupied = new Set(); // cases de 0,003° occupées par un réseau gardé
const caseOf = (v, di = 0, dj = 0) => (Math.floor(nodeLat.a[vNode.a[v]] / 300) + di) * 200000 + Math.floor(nodeLng.a[vNode.a[v]] / 300) + dj;
for (let v = 0; v < V; v++) if (find(v) === biggest) occupied.add(caseOf(v));
const kept = new Set([biggest]);
let droppedMeters = 0, islands = 0;
for (const c of order.slice(1)) {
  const vs = compVertices.get(c);
  let near = 0;
  for (const v of vs) { let hit = false; for (let i = -1; i <= 1 && !hit; i++) for (let j = -1; j <= 1 && !hit; j++) hit = occupied.has(caseOf(v, i, j)); if (hit) near++; }
  if (compLen.get(c) >= 1000 && near < vs.length / 2) {
    kept.add(c); islands++;
    for (const v of vs) occupied.add(caseOf(v));
  } else droppedMeters += compLen.get(c);
}
occupied.clear();
log(`${order.length} réseaux séparés : ${islands + 1} gardés, ${Math.round(droppedMeters / 1000)} km retirés`);

// ---------- Attributs des tronçons et tuiles ----------
/** Index de points par case de 100 unités (~110 m × 75 m). */
function pointGrid(count, lat, lng) {
  const m = new Map();
  for (let i = 0; i < count; i++) { const k = gridKey(lat(i), lng(i), 100), l = m.get(k); if (l) l.push(i); else m.set(k, [i]); }
  return (la, ln, radius) => {
    const out = [];
    const y = Math.floor(la / 100), x = Math.floor(ln / 100);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of m.get((y + i) * 1e6 + x + j) ?? []) if (dist(la, ln, lat(p), lng(p)) <= radius) out.push(p);
    return out;
  };
}
const lampsNear = pointGrid(lampsLat.n, (i) => lampsLat.a[i], (i) => lampsLng.a[i]);
const camerasNear = pointGrid(cameras.length, (i) => cameras[i][0], (i) => cameras[i][1]);

const TILE = 5000; // 0,05°
const eTile = new Float64Array(E).fill(NaN);
const eLat = new Int32Array(E), eLng = new Int32Array(E); // milieu du tronçon
const eCams = new Map();
const perLevel = [0, 0, 0, 0, 0, 0, 0, 0]; // mètres par densité de lampadaires
const perFlag = { lit: 0, dark: 0, unknown: 0, night: 0, park: 0, fast: 0 };
for (let e = 0; e < E; e++) {
  if (wrong[e] || !kept.has(find(eA.a[e]))) continue;
  const len = eLen.a[e];
  const pts = sample(e);
  const half = (pts.length >> 2) * 2;
  const la = pts[half], ln = pts[half + 1];
  let f = eFlags[e];
  f &= WRITTEN_FLAGS;
  if (lampsLat.n) {
    let near = 0;
    const lamps = new Set();
    for (let i = 0; i < pts.length; i += 2) {
      const l = lampsNear(pts[i], pts[i + 1], 30);
      if (l.length) near++;
      for (const x of l) lamps.add(x);
    }
    const covered = near >= (pts.length / 2) * 0.6;
    const [listed, complete] = inventoryCells.get(latLngToCell(la / 1e5, ln / 1e5, LAMP_CELL)) ?? [0, 0];
    if ((f & 3) === LIT_UNKNOWN) {
      if (covered) f = (f & ~3) | LIT_YES;
      // Inventaire complet de la ville : pas de lampadaire le long de cette rue.
      else if (complete >= 10) f = (f & ~3) | LIT_NO;
    }
    if ((f & 3) === LIT_YES) {
      // Lampadaires pour 100 m : ceux à moins de 30 m du tronçon s'étalent sur sa longueur plus 30 m à chaque bout.
      const per100 = (lamps.size * 100) / (len + 60);
      const level = Math.min(7, 1 + Math.floor(per100 / 1.5));
      // Hors inventaire, peu de lampadaires dans OpenStreetMap veut surtout dire « pas encore saisis ».
      if (listed >= 10 || level > 1) f |= level << LAMP_LEVEL_SHIFT;
    }
    perLevel[(f >> LAMP_LEVEL_SHIFT) & 7] += len;
  }
  if (cameras.length) {
    const cams = new Set();
    for (let i = 0; i < pts.length; i += 2) for (const c of camerasNear(pts[i], pts[i + 1], 30)) cams.add(c);
    if (cams.size) eCams.set(e, [...cams]);
  }
  eFlags[e] = f;
  perFlag[["dark", "lit", "unknown"][f & 3]] += len;
  if (f & CLOSED_AT_NIGHT) perFlag.night += len;
  if (f & IN_PARK) perFlag.park += len;
  if (f & FAST_ROAD) perFlag.fast += len;
  eLat[e] = la;
  eLng[e] = ln;
  eTile[e] = Math.floor(la / TILE) * 1e5 + Math.floor(ln / TILE) + 50000;
}
log("km par densité de lampadaires (0 : non mesurée) :", perLevel.map((v) => Math.round(v / 1000)));
log("km :", Object.fromEntries(Object.entries(perFlag).map(([k, v]) => [k, Math.round(v / 1000)])));

// ---------- Écriture ----------
const tiles = new Map();
for (let e = 0; e < E; e++) if (!Number.isNaN(eTile[e])) { const l = tiles.get(eTile[e]); if (l) l.push(e); else tiles.set(eTile[e], [e]); }
// Sommets utilisés par plusieurs tuiles : ils portent un numéro national pour recoller les tuiles.
const vTile = new Float64Array(V).fill(NaN);
const shared = new Uint8Array(V);
for (const [t, list] of tiles) for (const e of list) for (const v of [eA.a[e], eB.a[e]]) { if (Number.isNaN(vTile[v])) vTile[v] = t; else if (vTile[v] !== t) shared[v] = 1; }

class Column {
  constructor() { this.b = Buffer.allocUnsafe(4096); this.n = 0; }
  u(x) {
    if (this.n + 10 > this.b.length) this.b = Buffer.concat([this.b, Buffer.allocUnsafe(this.b.length)]);
    while (x > 127) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); }
    this.b[this.n++] = x;
  }
  s(x) { this.u(x < 0 ? -2 * x - 1 : 2 * x); }
  get bytes() { return this.b.subarray(0, this.n); }
}
// Lampadaires et caméras de chaque tuile, pour les montrer le long du trajet.
const tileOf = (la, ln) => Math.floor(la / TILE) * 1e5 + Math.floor(ln / TILE) + 50000;
const tileLamps = new Map();
for (let i = 0; i < lampsLat.n; i++) { const k = tileOf(lampsLat.a[i], lampsLng.a[i]), l = tileLamps.get(k); if (l) l.push(i); else tileLamps.set(k, [i]); }
/** Points triés du sud au nord, en différences [lat, lng, lat, lng…]. */
const packPoints = (points) => {
  let la = 0, ln = 0;
  return points.sort((a, b) => a[0] - b[0] || a[1] - b[1]).flatMap(([y, x]) => { const d = [y - la, x - ln]; la = y; ln = x; return d; });
};
mkdirSync(outDir, { recursive: true });
const fd = openSync(`${outDir}/rues.bin`, "w");
const index = {};
let offset = 0, edgesOut = 0;
for (const [key, list] of [...tiles].sort((a, b) => a[0] - b[0])) {
  list.sort((a, b) => a - b);
  const c = Object.fromEntries(["head", "nodes", "shared", "ends", "kind", "name", "len", "cell", "geom", "cams"].map((k) => [k, new Column()]));
  const local = new Map(), localNames = new Map(), localCells = new Map(), tileCams = new Set();
  let pla = 0, pln = 0, pShared = 0, nShared = 0, prev = 0, pCell = 0;
  const node = (v) => {
    let i = local.get(v);
    if (i === undefined) {
      local.set(v, (i = local.size));
      const la = nodeLat.a[vNode.a[v]], ln = nodeLng.a[vNode.a[v]];
      c.nodes.s(la - pla); c.nodes.s(ln - pln);
      pla = la; pln = ln;
      if (shared[v]) { c.shared.u(i - pShared); c.shared.u(v); pShared = i; nShared++; }
    }
    return i;
  };
  const intern = (m, k) => { let i = m.get(k); if (i === undefined) m.set(k, (i = m.size)); return i; };
  for (const e of list) {
    const w = eWay.a[e], a = node(eA.a[e]), b = node(eB.a[e]);
    c.ends.s(a - prev); c.ends.s(b - a); prev = b;
    c.kind.u(wayClass.a[w]); c.kind.u(eFlags[e]);
    c.name.u(wayName.a[w] < 0 ? 0 : intern(localNames, wayName.a[w]) + 1);
    c.len.u(Math.max(1, Math.round(eLen.a[e] * 10)));
    const cell = intern(localCells, latLngToCell(eLat[e] / 1e5, eLng[e] / 1e5, 9));
    c.cell.s(cell - pCell); pCell = cell;
    const s = eStart.a[e], end = eEnd.a[e];
    c.geom.u(end - s - 1);
    let la = nodeLat.a[wayRefs.a[s]], ln = nodeLng.a[wayRefs.a[s]];
    for (let i = s + 1; i < end; i++) { const p = wayRefs.a[i]; c.geom.s(nodeLat.a[p] - la); c.geom.s(nodeLng.a[p] - ln); la = nodeLat.a[p]; ln = nodeLng.a[p]; }
    const cams = eCams.get(e) ?? [];
    c.cams.u(cams.length);
    for (const x of cams) { c.cams.u(x); tileCams.add(x); }
  }
  for (const x of [local.size, list.length, nShared]) c.head.u(x);
  const text = Buffer.from(JSON.stringify([[...localNames.keys()].map((i) => names[i]), [...localCells.keys()], packPoints((tileLamps.get(key) ?? []).map((i) => [lampsLat.a[i], lampsLng.a[i]])), [...tileCams].map((i) => [i, ...cameras[i]])]));
  const parts = [...Object.values(c).map((x) => x.bytes), text];
  const sizes = Buffer.alloc(4 * parts.length);
  parts.forEach((p, i) => sizes.writeUInt32LE(p.length, 4 * i));
  const packed = brotliCompressSync(Buffer.concat([sizes, ...parts]), { params: { [constants.BROTLI_PARAM_QUALITY]: 6, [constants.BROTLI_PARAM_LGWIN]: 22 } });
  writeSync(fd, packed);
  index[`${Math.floor(key / 1e5)}_${key - Math.floor(key / 1e5) * 1e5 - 50000}`] = [offset, packed.length, list.length];
  offset += packed.length;
  edgesOut += list.length;
}
closeSync(fd);
writeFileSync(`${outDir}/rues.json`, JSON.stringify({
  version: 1,
  attribution: "© les contributeurs d'OpenStreetMap (ODbL)" + (lampsFile ? " ; lampadaires : inventaires publics (Licence Ouverte)" : ""),
  license: "https://www.openstreetmap.org/copyright",
  osmDate: date,
  zone,
  classes: CLASSES,
  tileDegrees: TILE / 1e5,
  bytes: offset,
  tiles: index,
}));
log(`${edgesOut} tronçons, ${tiles.size} tuiles, ${(offset / 1e6).toFixed(1)} Mo`);
