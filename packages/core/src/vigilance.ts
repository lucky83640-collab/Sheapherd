import { incidentWeight } from "./risk.js";
import type { Incident } from "./types.js";

/**
 * Niveaux de vigilance d'une cellule de la grille (H3 résolution 9, ~0,1 km²), partout en France.
 *
 * Méthode (voir docs/VIGILANCE.md) :
 *   Vigilance = Prior_commune × Lieu(jour|nuit) / Lieu_moyen_commune × Nuit × θ_signalements
 *
 * - Le prior vient des chiffres SSMSI de la commune (de l'arrondissement à Paris, Lyon et Marseille),
 *   rapportés à la moyenne nationale. Son influence est plafonnée.
 * - Le chiffre officiel est une moyenne pour toute la commune : on le répartit entre les cellules selon
 *   le type de lieu (rues commerçantes, gares, bars le soir, quartiers calmes). Diviser par la moyenne
 *   de la commune évite de compter deux fois l'effet de son centre.
 * - À lieu égal, la nuit n'est jamais plus basse que le jour.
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

/** Indice SSMSI d'une commune ou d'un arrondissement. */
export interface AreaPrior {
  code: string;
  name: string;
  /** Indice SSMSI (1 = moyenne nationale), ou null si la commune n'a pas assez de chiffres publiés. */
  rate: number | null;
}

/** Ce que l'on sait du lieu lui-même (Sirene, arrêts de transport). */
export interface Place {
  /** Établissements actifs de toute nature : indique si la cellule est bâtie. */
  establishments: number;
  /** Commerces, restaurants, bars et hôtels. */
  shops: number;
  bars: number;
  /** Quais et arrêts de transport en commun. */
  stops: number;
  station: boolean;
}

export interface VigilanceContext {
  /** Effet de lieu moyen de la commune, de jour, pondéré par l'activité (voir averagePlaceEffect). */
  averagePlace: number;
  /** Signalements attendus par cellule en moyenne sur la commune (pour le lissage). */
  expectedReportsPerCell: number;
}

export interface CellInput {
  prior: AreaPrior | undefined;
  place: Place;
  /** Points lumineux dans la cellule, ou null si la ville n'a pas publié son inventaire. */
  lamps: number | null;
  /** Éclairage de la commune probablement éteint en cœur de nuit (satellite), null si inconnu. */
  lightsOff: boolean | null;
  /** Signalements situés dans la cellule. */
  incidents: Incident[];
}

export interface VigilanceFactor {
  label: string;
  /** Multiplicateur appliqué (1 = sans effet). */
  effect: number;
}

export interface CellVigilance {
  /** null : pas de données (chiffres officiels non publiés et pas assez de signalements). */
  level: VigilanceLevel | null;
  label: string;
  value: number | null;
  factors: VigilanceFactor[];
}

export const NO_DATA_LABEL = "Pas de données";

export const MIN_DISTINCT_REPORTERS = 3;
/** Poids du prior de lissage, en « signalements fictifs ». */
export const SMOOTHING_K = 5;

const BARS_EFFECT = 1.2;
const BARS_LABEL = "Plusieurs bars ouverts le soir";
const REPORTS_LABEL = "Signalements récents d'utilisatrices et utilisateurs";

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Effet du prior officiel : racine de l'indice, bornée entre 0,7 et 1,6. */
export function priorEffect(prior: AreaPrior | undefined): number {
  if (!prior || prior.rate == null) return 1;
  return clamp(Math.sqrt(prior.rate), 0.7, 1.6);
}

/** Pôle de transport : 1 % des cellules desservies les plus denses en arrêts, ou gare avec correspondances. */
export const isHub = (p: Place) => p.stops >= 7 || (p.station && p.stops >= 3);

/**
 * Effet du lieu. Le jour, la foule (rues commerçantes, gares) favorise les vols ; les secteurs calmes sont plus bas.
 * La nuit, les bars et les pôles de transport comptent davantage, et un secteur désert n'est plus un avantage.
 */
export function placeEffect(p: Place, night: boolean): { effect: number; factors: VigilanceFactor[] } {
  const factors: VigilanceFactor[] = [];
  let effect = 1;
  const apply = (label: string, x: number) => {
    effect *= x;
    factors.push({ label, effect: x });
  };
  if (p.shops >= 60) apply("Rues commerçantes très fréquentées", 1.35);
  else if (p.shops >= 25) apply("Rues commerçantes fréquentées", 1.2);
  else if (p.shops < 8 && !night) apply(p.establishments > 0 ? "Secteur calme" : "Secteur peu bâti", 0.9);
  if (isHub(p)) apply(p.station ? "Gare et correspondances" : "Pôle de transport", 1.15);
  if (night && p.bars >= 4) apply(BARS_LABEL, BARS_EFFECT);
  return { effect, factors };
}

/** Effet de lieu moyen d'une commune, de jour, pondéré par le nombre d'établissements de chaque cellule. */
export function averagePlaceEffect(places: Iterable<Place>): number {
  let sum = 0;
  let weight = 0;
  for (const p of places) {
    sum += placeEffect(p, false).effect * p.establishments;
    weight += p.establishments;
  }
  return weight > 0 ? sum / weight : 1;
}

/** À lieu égal, la vigilance monte la nuit : moins de passage, moins de visibilité. */
export const NIGHT_EFFECT = 1.1;

/**
 * Effet de l'éclairage la nuit. Inventaire des lampadaires s'il existe (Marseille : médiane de 33 par
 * cellule éclairée), sinon extinction nocturne de la commune vue par satellite. Le jour : 1.
 * Le bonus d'une rue bien éclairée reste plus petit que NIGHT_EFFECT : la nuit ne passe jamais sous le jour.
 */
export const WELL_LIT_LAMPS = 30;
export const DARK_LAMPS = 10;

export function lightingEffect(lamps: number | null, lightsOff: boolean | null, night: boolean): number {
  if (!night) return 1;
  if (lamps != null) return lamps >= WELL_LIT_LAMPS ? 0.92 : lamps >= DARK_LAMPS ? 1 : 1.2;
  return lightsOff ? 1.1 : 1;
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

/** 1 = moyenne nationale de jour : un lieu ordinaire reste dans les deux premiers niveaux, même la nuit. */
export function valueToLevel(value: number): VigilanceLevel {
  if (value >= 2.2) return 4;
  if (value >= 1.7) return 3;
  if (value >= 1.3) return 2;
  if (value >= 1) return 1;
  return 0;
}

export function cellVigilance(cell: CellInput, ctx: VigilanceContext, night: boolean, now = new Date()): CellVigilance {
  const p = priorEffect(cell.prior);
  const place = placeEffect(cell.place, night);
  const l = lightingEffect(cell.lamps, cell.lightsOff, night);
  const r = reportsEffect(cell.incidents, ctx.expectedReportsPerCell, now);
  const known = cell.prior?.rate != null;
  const factors: VigilanceFactor[] = [];
  if (known) factors.push({ label: `Statistiques officielles : ${cell.prior!.name}`, effect: round(p) });
  else factors.push({ label: "Chiffres officiels non publiés pour cette commune (trop peu de faits enregistrés)", effect: 1 });
  factors.push(...place.factors);
  if (night) factors.push({ label: "Nuit", effect: NIGHT_EFFECT });
  if (l !== 1) {
    const label = cell.lamps == null ? "Éclairage public probablement éteint en cœur de nuit" : l < 1 ? "Rue bien éclairée la nuit" : "Peu d'éclairage la nuit";
    factors.push({ label, effect: l });
  }
  if (r !== 1) factors.push({ label: REPORTS_LABEL, effect: round(r) });
  // Sans chiffre officiel ni signalements suffisants, on n'invente pas de niveau.
  if (!known && r === 1) return { level: null, label: NO_DATA_LABEL, value: null, factors };
  const value = round(((p * place.effect) / ctx.averagePlace) * (night ? NIGHT_EFFECT : 1) * l * r);
  const level = valueToLevel(value);
  return { level, label: VIGILANCE_LABELS[level], value, factors };
}

/** Cellule d'un pays hors de France (docs/VIGILANCE-MONDE.md). */
export interface CountryCellInput {
  /** District et son indice (1 = moyenne de SON pays) ; undefined ou rate null : pas de chiffres. */
  prior: AreaPrior | undefined;
  /** Effet du lieu, déjà rapporté à la moyenne du district. */
  local: number;
  /** L'effet du lieu vient-il de faits localisés par la police ? Sinon, du type de lieu. */
  measured: boolean;
  /** Au moins 4 bars dans la cellule. */
  bars: boolean;
  incidents: Incident[];
}

/** Même échelle et mêmes seuils qu'en France ; l'éclairage n'y est pas connu. */
export function countryCellVigilance(cell: CountryCellInput, night: boolean, now = new Date()): CellVigilance {
  const known = cell.prior?.rate != null;
  // Sans moyenne de signalements par pays, on attend un signalement par cellule : effet prudent.
  const reports = reportsEffect(cell.incidents, 1, now);
  if (!known && reports === 1) {
    return { level: null, label: NO_DATA_LABEL, value: null, factors: [{ label: "Pas de chiffres officiels publiés ici", effect: 1 }] };
  }
  const p = priorEffect(cell.prior);
  const factors: VigilanceFactor[] = [];
  if (known) factors.push({ label: `Statistiques officielles : ${cell.prior!.name}`, effect: round(p) });
  if (known && cell.local !== 1) {
    factors.push({
      label: cell.measured
        ? cell.local > 1 ? "Plus de faits enregistrés ici que dans le reste du district" : "Moins de faits enregistrés ici que dans le reste du district"
        : cell.local > 1 ? "Lieu plus fréquenté que le reste du district" : "Lieu plus calme que le reste du district",
      effect: cell.local,
    });
  }
  let value = p * (known ? cell.local : 1);
  if (night) {
    value *= NIGHT_EFFECT * (cell.bars ? BARS_EFFECT : 1);
    if (cell.bars) factors.push({ label: BARS_LABEL, effect: BARS_EFFECT });
    factors.push({ label: "Nuit", effect: NIGHT_EFFECT });
  }
  if (reports !== 1) factors.push({ label: REPORTS_LABEL, effect: round(reports) });
  value = round(value * reports);
  const level = valueToLevel(value);
  return { level, label: VIGILANCE_LABELS[level], value, factors };
}

const round = (x: number) => Math.round(x * 100) / 100;
