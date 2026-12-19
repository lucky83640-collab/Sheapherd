#!/usr/bin/env node
/**
 * Compte les points d'éclairage public par cellule H3 (résolution 9) et écrit data/marseille-eclairage.json.
 *
 * Usage : node scripts/import-eclairage.mjs <MARSEILLE_ECLAIRAGE_2023.csv>
 * Source : « Marseille - Éclairage 2023 », data.gouv.fr / DataSud, Licence Ouverte.
 * Seuls les ouvrages du domaine « Eclairage public » sont comptés (pas les illuminations ni les parcs).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { latLngToCell } from "h3-js";

const [file] = process.argv.slice(2);
if (!file) {
  console.error("Usage : node scripts/import-eclairage.mjs <fichier.csv>");
  process.exit(1);
}
const [head, ...rows] = readFileSync(file, "utf8").trim().split(/\r?\n/);
const col = Object.fromEntries(head.split(",").map((c, i) => [c, i]));
const counts = {};
let kept = 0;
for (const row of rows) {
  const c = row.split(",");
  if (c[col.DOMAINE] !== "Eclairage public") continue;
  const lat = Number(c[col.LATITUDE]);
  const lng = Number(c[col.LONGITUDE]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  const h3 = latLngToCell(lat, lng, 9);
  counts[h3] = (counts[h3] ?? 0) + 1;
  kept++;
}
const out = {
  source: "Marseille - Éclairage 2023 (Licence Ouverte). Inventaire figé depuis la reprise par la Métropole en 2024, sans horaires d'extinction.",
  url: "https://www.data.gouv.fr/datasets/marseille-eclairage-2023",
  resolution: 9,
  points: kept,
  counts,
};
writeFileSync(new URL("../data/marseille-eclairage.json", import.meta.url), JSON.stringify(out) + "\n");
console.log(`${kept} points d'éclairage public dans ${Object.keys(counts).length} cellules`);
