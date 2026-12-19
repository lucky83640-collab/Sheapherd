import { incidentWeight } from "./risk.js";
import type { Incident } from "./types.js";

/**
 * Niveaux de vigilance d'une cellule de la grille (H3 résolution 9, ~0,1 km²).
 *
 * Méthode (voir docs/VIGILANCE.md) :
 *   Vigilance = Prior_arrondissement × Environnement(jour/nuit) × θ_signalements
 *
 * - Le prior vient du taux SSMSI de l'arrondissement. Son influence est plafonnée :
 *   c'est une toile de fond, pas un verdict.
 * - L'environnement ne compte que la nuit pour l'instant : éclairage public.
 * - θ vaut 1 tant que la cellule n'a pas au moins MIN_DISTINCT_REPORTERS
 *   signalants distincts, puis il est lissé (bayésien empirique) et plafonné.
 *
 * Les niveaux décrivent des lieux, jamais des personnes : aucune donnée sociale
 * (QPV, revenus, origine) n'entre dans le calcul.
 */
export type VigilanceLevel = 0 | 1 | 2 | 3 | 4;

export const VIGILANCE_LABELS: Record<VigilanceLevel, string> = {
  0: "Vigilance habituelle",
  1: "Vigilance légère",
  2: "Vigilance modérée",
  3: "Vigilance élevée",
  4: "Vigilance très élevée",
};

/** Taux de faits d'un arrondissement (SSMSI), déjà filtré sur les catégories pertinentes. */
export interface AreaPrior {
  code: string;
  name: string;
  /** Taux relatif de l'arrondissement (indice SSMSI, 1 = arrondissement médian). */
  rate: number;
}

export interface VigilanceContext {
  /** Taux de référence de la ville (médiane des arrondissements) pour normaliser les priors. */
  referenceRate: number;
  /** Signalements attendus par cellule en moyenne sur la ville (pour le lissage). */
  expectedReportsPerCell: number;
}

export interface CellInput {
  prior: AreaPrior | undefined;
  /** Nombre de points lumineux dans la cellule, ou null si la donnée n'est pas importée. */
  lamps: number | null;
  /** Signalements situés dans la cellule. */
  incidents: Incident[];
}

export interface VigilanceFactor {
  label: string;
  /** Multiplicateur appliqué (1 = sans effet). */
  effect: number;
}

export interface CellVigilance {
  level: VigilanceLevel;
  label: string;
  value: number;
  factors: VigilanceFactor[];
}

export const MIN_DISTINCT_REPORTERS = 3;
/** Poids du prior de lissage, en « signalements fictifs ». */
export const SMOOTHING_K = 5;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Effet du prior d'arrondissement : racine du ratio, bornée entre 0,7 et 1,4. */
export function priorEffect(prior: AreaPrior | undefined, referenceRate: number): number {
  if (!prior || referenceRate <= 0) return 1;
  return clamp(Math.sqrt(prior.rate / referenceRate), 0.7, 1.4);
}

/**
 * Effet de l'éclairage la nuit, d'après le nombre de points lumineux dans la cellule (~0,1 km²).
 * À Marseille, la médiane est de 33 par cellule éclairée. ≥ 30 : ×0,85 ; < 10 : ×1,3. Le jour : 1.
 */
export const WELL_LIT_LAMPS = 30;
export const DARK_LAMPS = 10;

export function lightingEffect(lamps: number | null, night: boolean): number {
  if (!night || lamps == null) return 1;
  if (lamps >= WELL_LIT_LAMPS) return 0.85;
  if (lamps >= DARK_LAMPS) return 1;
  return 1.3;
}

/**
 * Multiplicateur des signalements. 1 tant que moins de MIN_DISTINCT_REPORTERS
 * personnes distinctes ont signalé dans la cellule. Ensuite :
 * θ = (n + k·m) / ((1 + k)·m), plafonné entre 0,8 et 2,5,
 * où n est la somme pondérée des signalements (gravité, ancienneté, vérification).
 */
export function reportsEffect(incidents: Incident[], expectedPerCell: number, now = new Date()): number {
  const reporters = new Set(incidents.map((i) => i.reporterId).filter(Boolean));
  if (reporters.size < MIN_DISTINCT_REPORTERS) return 1;
  // Ramène le poids d'un incident (≈ 2 à 15) à l'échelle d'un signalement.
  const n = incidents.reduce((sum, i) => sum + incidentWeight(i, now) / 5, 0);
  const m = Math.max(expectedPerCell, 0.01);
  return clamp((n + SMOOTHING_K * m) / ((1 + SMOOTHING_K) * m), 0.8, 2.5);
}

export function valueToLevel(value: number): VigilanceLevel {
  if (value >= 2) return 4;
  if (value >= 1.5) return 3;
  if (value >= 1.15) return 2;
  if (value >= 0.95) return 1;
  return 0;
}

export function cellVigilance(cell: CellInput, ctx: VigilanceContext, night: boolean, now = new Date()): CellVigilance {
  const p = priorEffect(cell.prior, ctx.referenceRate);
  const l = lightingEffect(cell.lamps, night);
  const r = reportsEffect(cell.incidents, ctx.expectedReportsPerCell, now);
  const factors: VigilanceFactor[] = [];
  if (cell.prior) factors.push({ label: `Statistiques officielles du ${cell.prior.name}`, effect: round(p) });
  if (l !== 1) factors.push({ label: l < 1 ? "Rue bien éclairée la nuit" : "Peu d'éclairage la nuit", effect: l });
  if (r !== 1) factors.push({ label: "Signalements récents d'utilisatrices et utilisateurs", effect: round(r) });
  const value = round(p * l * r);
  const level = valueToLevel(value);
  return { level, label: VIGILANCE_LABELS[level], value, factors };
}

const round = (x: number) => Math.round(x * 100) / 100;
