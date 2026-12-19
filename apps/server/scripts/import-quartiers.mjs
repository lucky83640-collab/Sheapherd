#!/usr/bin/env node
/**
 * Convertit les 111 quartiers de Marseille (GeoJSON, Licence Ouverte) en data/marseille-quartiers.json.
 * Chaque quartier porte le code INSEE de son arrondissement (DEPCO), ce qui donne les vraies
 * frontières des 16 arrondissements et le contour de la ville (la mer et les communes voisines sont exclues).
 *
 * Usage : node scripts/import-quartiers.mjs <quartiers-marseille.geojson>
 * Source : https://www.data.gouv.fr/datasets/quartiers-de-marseille-1
 */
import { readFileSync, writeFileSync } from "node:fs";

const [file] = process.argv.slice(2);
if (!file) {
  console.error("Usage : node scripts/import-quartiers.mjs <fichier.geojson>");
  process.exit(1);
}
const geo = JSON.parse(readFileSync(file, "utf8"));
const r5 = (x) => Math.round(x * 1e5) / 1e5;

/** Anneau GeoJSON [lng, lat][] → [lat, lng][] arrondi à ~1 m, sans doublons consécutifs. */
function ring(coords) {
  const out = [];
  for (const [lng, lat] of coords) {
    const p = [r5(lat), r5(lng)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

const quartiers = geo.features.map((f) => {
  const { type, coordinates } = f.geometry;
  const polygons = type === "Polygon" ? [coordinates] : coordinates;
  return {
    code: f.properties.code_qua,
    name: f.properties.nom,
    area: f.properties.DEPCO,
    // Chaque polygone : [contour extérieur, ...trous]
    polygons: polygons.map((rings) => rings.map(ring)),
  };
});

const out = {
  source: "Quartiers de Marseille (111 quartiers historiques, Licence Ouverte)",
  url: "https://www.data.gouv.fr/datasets/quartiers-de-marseille-1",
  quartiers,
};
writeFileSync(new URL("../data/marseille-quartiers.json", import.meta.url), JSON.stringify(out) + "\n");
console.log(`${quartiers.length} quartiers, ${new Set(quartiers.map((q) => q.area)).size} arrondissements`);
