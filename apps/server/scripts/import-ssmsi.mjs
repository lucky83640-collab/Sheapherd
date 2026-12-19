#!/usr/bin/env node
/**
 * Met à jour data/marseille.json avec les taux SSMSI réels des 16 arrondissements.
 *
 * Usage : node scripts/import-ssmsi.mjs <base-communale.csv.gz> [annéeFin=2025] [nbAnnées=3]
 * Fichier : « COM - Base statistique communale de la délinquance enregistrée » (csv compressé), data.gouv.fr.
 *
 * Les indicateurs n'ont pas la même unité de compte (victime, infraction) : on ne les additionne pas.
 * Pour chaque indicateur, on rapporte le taux pour mille de l'arrondissement à la médiane des
 * arrondissements, puis on fait la moyenne géométrique des ratios. L'indice obtenu vaut 1 pour
 * un arrondissement « médian ». Les valeurs masquées (ndiff) sont ignorées.
 */
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";

const INDICATORS = ["Violences physiques hors cadre familial", "Violences sexuelles", "Vols violents sans arme"];
const [file, endYearArg = "2025", yearsArg = "3"] = process.argv.slice(2);
if (!file) {
  console.error("Usage : node scripts/import-ssmsi.mjs <fichier.csv.gz> [annéeFin] [nbAnnées]");
  process.exit(1);
}
const endYear = Number(endYearArg);
const years = new Set(Array.from({ length: Number(yearsArg) }, (_, i) => String(endYear - i)));
const cityPath = new URL("../data/marseille.json", import.meta.url);
const city = JSON.parse(readFileSync(cityPath, "utf8"));
const codes = new Set(city.areas.map((a) => a.code));

/** rates[code][indicateur] = liste des taux pour mille diffusés sur la période */
const rates = {};
const unq = (s) => s.replace(/^"|"$/g, "");
const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()) });
let header;
for await (const line of lines) {
  const cols = line.split(";").map(unq);
  if (!header) {
    header = Object.fromEntries(cols.map((c, i) => [c, i]));
    continue;
  }
  const code = cols[header.CODGEO_2026];
  if (!codes.has(code) || !years.has(cols[header.annee])) continue;
  const indicator = cols[header.indicateur];
  if (!INDICATORS.includes(indicator) || cols[header.est_diffuse] !== "diff") continue;
  const rate = Number(cols[header.taux_pour_mille].replace(",", "."));
  if (!Number.isFinite(rate)) continue;
  ((rates[code] ??= {})[indicator] ??= []).push(rate);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const medians = Object.fromEntries(
  INDICATORS.map((ind) => [ind, median(Object.values(rates).filter((r) => r[ind]).map((r) => mean(r[ind])))]),
);

for (const area of city.areas) {
  const r = rates[area.code] ?? {};
  const ratios = INDICATORS.filter((ind) => r[ind]).map((ind) => mean(r[ind]) / medians[ind]);
  if (ratios.length === 0) {
    console.warn(`${area.code} : aucune donnée diffusée, indice neutre`);
    area.rate = 1;
  } else {
    area.rate = Math.round(Math.exp(mean(ratios.map(Math.log))) * 100) / 100;
  }
  area.detail = Object.fromEntries(INDICATORS.filter((ind) => r[ind]).map((ind) => [ind, Math.round(mean(r[ind]) * 100) / 100]));
}

const period = `${endYear - years.size + 1}-${endYear}`;
city.demo = false;
city.note = `Indice SSMSI ${period} (moyenne géométrique des ratios à la médiane des arrondissements, taux pour 1 000 habitants) : ${INDICATORS.join(", ")}. Centres d'arrondissement approximatifs, en attendant les contours officiels.`;
city.source = {
  label: `SSMSI, délinquance enregistrée ${period} par arrondissement`,
  url: "https://www.data.gouv.fr/datasets/bases-statistiques-communale-departementale-et-regionale-de-la-delinquance-enregistree-par-la-police-et-la-gendarmerie-nationales",
};
writeFileSync(cityPath, JSON.stringify(city, null, 2) + "\n");
console.table(city.areas.map((a) => ({ code: a.code, indice: a.rate, ...a.detail })));
