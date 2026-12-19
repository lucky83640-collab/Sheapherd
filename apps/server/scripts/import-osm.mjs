#!/usr/bin/env node
/**
 * Construit le graphe piéton de Marseille à partir d'extraits OpenStreetMap (réponses JSON d'Overpass,
 * « out body geom ») et écrit data/marseille-rues.json.gz.
 *
 * Usage : node scripts/import-osm.mjs <extrait1.json> [extrait2.json ...]
 * Requête Overpass : voir docs/NAVIGATION.md.
 *
 * Licence : données © les contributeurs d'OpenStreetMap, ODbL. Le fichier produit reste sous ODbL ;
 * l'attribution doit être visible sur la carte. Les signalements Sheapherd ne sont JAMAIS fusionnés
 * dans ce fichier (ils restent dans une table séparée), pour ne pas tomber sous le partage à l'identique.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage : node scripts/import-osm.mjs <extrait.json> ...");
  process.exit(1);
}

// Classes de voies : la fréquentation est estimée d'après le type de rue (faute de comptages piétons ouverts).
const CLASSES = [
  "primary", "secondary", "tertiary", "pedestrian", "residential", "living_street",
  "unclassified", "service", "footway", "cycleway", "steps", "path", "track",
];
const classOf = (hw) => CLASSES.indexOf(hw.replace(/_link$/, ""));

// Contour de Marseille (111 quartiers) : on ne garde que les tronçons qui touchent la ville.
const quartiers = JSON.parse(readFileSync(new URL("../data/marseille-quartiers.json", import.meta.url), "utf8")).quartiers;
const polys = quartiers.flatMap((q) => q.polygons.map((rings) => {
  const outer = rings[0];
  const lats = outer.map((p) => p[0]);
  const lngs = outer.map((p) => p[1]);
  return { rings, s: Math.min(...lats), n: Math.max(...lats), w: Math.min(...lngs), e: Math.max(...lngs) };
}));
function inRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ai, bi] = ring[i];
    const [aj, bj] = ring[j];
    if (ai > lat !== aj > lat && lng < ((bj - bi) * (lat - ai)) / (aj - ai) + bi) inside = !inside;
  }
  return inside;
}
const inCity = (lat, lng) =>
  polys.some((p) => lat >= p.s && lat <= p.n && lng >= p.w && lng <= p.e && inRing(lat, lng, p.rings[0]) && !p.rings.slice(1).some((h) => inRing(lat, lng, h)));

const ways = new Map();
const cameras = new Map();
for (const f of files) {
  for (const el of JSON.parse(readFileSync(f, "utf8")).elements) {
    if (el.type === "way" && el.geometry && el.nodes?.length === el.geometry.length) ways.set(el.id, el);
    // Caméras de vidéoprotection sur la voie publique seulement (pas les lecteurs de plaques ni l'intérieur des commerces).
    else if (el.type === "node" && el.tags?.surveillance === "public" && el.tags?.["surveillance:type"] !== "ALPR") {
      cameras.set(el.id, [el.lat, el.lon]);
    }
  }
}

// Un nœud devient sommet du graphe s'il est partagé par plusieurs voies ou en bout de voie.
const uses = new Map();
for (const w of ways.values()) {
  w.nodes.forEach((id, i) => {
    const end = i === 0 || i === w.nodes.length - 1;
    uses.set(id, (uses.get(id) ?? 0) + (end ? 2 : 1));
  });
}

const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;
function dist(a, b) {
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const e5 = (x) => Math.round(x * 1e5);

const nodeIndex = new Map();
const nodes = []; // [lat*1e5, lng*1e5, ...]
function vertex(id, p) {
  let idx = nodeIndex.get(id);
  if (idx === undefined) {
    idx = nodes.length / 2;
    nodeIndex.set(id, idx);
    nodes.push(e5(p[0]), e5(p[1]));
  }
  return idx;
}

// Arête : [a, b, longueur (m), classe, éclairage OSM (1 oui, 0 non, -1 inconnu), nom (index), géométrie intermédiaire]
const edges = [];
const names = [];
const nameIndex = new Map();
const nameId = (n) => {
  if (!n) return -1;
  if (!nameIndex.has(n)) nameIndex.set(n, names.push(n) - 1);
  return nameIndex.get(n);
};

for (const w of ways.values()) {
  const cls = classOf(w.tags.highway);
  if (cls < 0) continue;
  const lit = w.tags.lit === "yes" || w.tags.lit === "24/7" || w.tags.lit === "automatic" ? 1 : w.tags.lit === "no" ? 0 : -1;
  const name = nameId(w.tags.name);
  const pts = w.geometry.map((g) => [g.lat, g.lon]);
  let start = 0;
  for (let i = 1; i < pts.length; i++) {
    if (i < pts.length - 1 && (uses.get(w.nodes[i]) ?? 0) < 2) continue;
    const seg = pts.slice(start, i + 1);
    if (seg.some(([la, ln]) => inCity(la, ln))) {
      let len = 0;
      for (let k = 1; k < seg.length; k++) len += dist(seg[k - 1], seg[k]);
      const a = vertex(w.nodes[start], seg[0]);
      const b = vertex(w.nodes[i], seg[seg.length - 1]);
      if (a !== b) {
        const mid = seg.slice(1, -1).flatMap(([la, ln]) => [e5(la), e5(ln)]);
        edges.push([a, b, Math.round(len * 10) / 10, cls, lit, name, mid]);
      }
    }
    start = i;
  }
}

// Ne garde que la plus grande composante connexe : un îlot isolé (cour, parking fermé) ne doit pas
// capter le départ ou l'arrivée d'un trajet.
{
  const n = nodes.length / 2;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (const [a, b] of edges) parent[find(a)] = find(b);
  const size = new Map();
  for (let i = 0; i < n; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
  const main = [...size.entries()].sort((x, y) => y[1] - x[1])[0][0];
  const remap = new Int32Array(n).fill(-1);
  const kept = [];
  for (let i = 0; i < n; i++) {
    if (find(i) === main) {
      remap[i] = kept.length / 2;
      kept.push(nodes[2 * i], nodes[2 * i + 1]);
    }
  }
  const before = edges.length;
  const keptEdges = edges.filter(([a]) => remap[a] >= 0).map(([a, b, ...rest]) => [remap[a], remap[b], ...rest]);
  edges.length = 0;
  for (const e of keptEdges) edges.push(e);
  nodes.length = 0;
  for (const x of kept) nodes.push(x);
  console.log(`Composante principale : ${edges.length} tronçons gardés sur ${before}`);
}

const out = {
  attribution: "© les contributeurs d'OpenStreetMap (ODbL)",
  license: "https://www.openstreetmap.org/copyright",
  generatedAt: new Date().toISOString(),
  classes: CLASSES,
  names,
  nodes,
  edges,
  cameras: [...cameras.values()].map(([la, ln]) => [e5(la), e5(ln)]),
};
const gz = gzipSync(JSON.stringify(out));
writeFileSync(new URL("../data/marseille-rues.json.gz", import.meta.url), gz);
console.log(
  `${ways.size} voies → ${nodes.length / 2} sommets, ${edges.length} tronçons, ${cameras.size} caméras, ${(gz.length / 1e6).toFixed(1)} Mo`,
);
