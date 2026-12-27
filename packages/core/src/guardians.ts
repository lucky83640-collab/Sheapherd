/**
 * Règles de l'entraide entre une personne en danger et les Gardiens.
 * Fonctions pures : le serveur les applique, les tests les vérifient.
 *
 * Rien ici ne concerne le 17, le 112 ou le 114 : ces appels ne sont jamais limités.
 */
import { distanceMeters } from "./geo.js";
import type { LatLng } from "./types.js";

/** Rayon de la zone approximative montrée aux Gardiens qui ne sont pas (encore) retenus. */
export const FUZZY_RADIUS_METERS = 150;
/** Délai laissé aux autres Gardiens après la première réponse, avant de retenir le plus proche. */
export const SELECTION_WINDOW_MS = 10_000;
/** Une alerte sans Gardien retenu se ferme seule après ce délai. */
export const ALERT_EXPIRY_MS = 15 * 60_000;
/** Un Gardien retenu qui ne donne plus signe de vie en route est remplacé après ce délai. */
export const GUARDIAN_SILENCE_MS = 5 * 60_000;
/** Distance sous laquelle le Gardien est considéré sur place. */
export const ON_SITE_METERS = 60;

/** Sans nouvelle position pendant ce délai, on ne sait plus si le Gardien est proche : elle est effacée. */
export const POSITION_MAX_AGE_MS = 30 * 60_000;

/** Un GPS se trompe souvent de 10 à 50 m. Cette marge évite d'écarter un Gardien proche, sans élargir davantage. */
export const GPS_MARGIN_MAX_METERS = 50;

/** true si le Gardien peut être dans le périmètre, compte tenu de la précision des deux positions (null : inconnue). */
export function isWithinReach(distance: number, reach: number, accuracyA: number | null, accuracyB: number | null): boolean {
  const margin = Math.hypot(accuracyA ?? GPS_MARGIN_MAX_METERS, accuracyB ?? GPS_MARGIN_MAX_METERS);
  return distance - Math.min(margin, GPS_MARGIN_MAX_METERS) <= reach;
}

/**
 * Sans réponse, l'alerte s'étend par étapes à des Gardiens plus éloignés. Jamais au-delà de 300 m
 * (décision d'Antoine, 27 déc. 2026). Seul endroit à modifier : le serveur et l'app s'y adaptent.
 */
export const REACH_STEPS = [
  { afterMs: 0, meters: 200 },
  { afterMs: 30_000, meters: 300 },
] as const;

/** Distances maximales que chaque Gardien peut choisir. La plus grande est celle de départ. */
export const RADIUS_CHOICES: readonly number[] = REACH_STEPS.map((step) => step.meters);

/** Distance jusqu'à laquelle une alerte est proposée, selon le temps écoulé depuis son lancement. */
export function reachMeters(elapsedMs: number): number {
  return REACH_STEPS.reduce<number>((reach, step) => (elapsedMs >= step.afterMs ? step.meters : reach), REACH_STEPS[0].meters);
}

/** Mots communs : courts, faciles à dire et à comprendre dans le bruit. */
export const CODE_WORDS = [
  "OLIVE", "CITRON", "NUAGE", "BATEAU", "TULIPE", "VIOLON", "CERISE", "SAPIN", "PIANO", "MIEL",
  "CANARD", "SOLEIL", "GUITARE", "TOMATE", "FUSEE", "LAVANDE", "PINGOUIN", "ROCHER", "BALLON", "CANNELLE",
];

/** Mois civil à l'heure de Paris, au format « 2026-12 ». */
export function parisMonth(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}`;
}

export function parisHour(date: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(date));
}

/** true si l'heure est dans la plage. Une plage peut passer minuit ; début = fin signifie toute la journée. */
export function isWithinHours(hour: number, hours: { start: number; end: number }): boolean {
  const { start, end } = hours;
  if (start === end) return true;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export interface PastAlert {
  createdAt: string;
  /** Un Gardien a été retenu : seules ces alertes comptent dans la limite. */
  counted: boolean;
  complaintFiled: boolean;
}

export type AlertPermission = { allowed: true } | { allowed: false; reason: "abonnement_requis" | "plainte_requise" | "limite_mensuelle" };

/**
 * L'alerte aux Gardiens fait partie de l'abonnement :
 * 1 alerte par mois civil, non cumulable, et une plainte est obligatoire après une alerte
 * avant d'en utiliser une autre (décisions d'Antoine, 26 déc. 2026).
 */
export function alertPermission(past: PastAlert[], now: Date, subscribed: boolean): AlertPermission {
  if (!subscribed) return { allowed: false, reason: "abonnement_requis" };
  const counted = past.filter((a) => a.counted);
  if (counted.some((a) => !a.complaintFiled)) return { allowed: false, reason: "plainte_requise" };
  const month = parisMonth(now);
  if (counted.some((a) => parisMonth(new Date(a.createdAt)) === month)) return { allowed: false, reason: "limite_mensuelle" };
  return { allowed: true };
}

/**
 * Centre d'une zone approximative qui contient la vraie position sans être centrée dessus.
 * À tirer une seule fois par alerte : plusieurs tirages permettraient de retrouver la position.
 */
export function fuzzyCenter(p: LatLng, random: () => number = Math.random): LatLng {
  const distance = FUZZY_RADIUS_METERS * 0.9 * Math.sqrt(random());
  const angle = 2 * Math.PI * random();
  const metersPerDegree = 111_320;
  return {
    lat: p.lat + (distance * Math.cos(angle)) / metersPerDegree,
    lng: p.lng + (distance * Math.sin(angle)) / (metersPerDegree * Math.cos((p.lat * Math.PI) / 180)),
  };
}

/** Parmi les Gardiens volontaires, retient le plus proche. */
export function nearestCandidate<T extends { position: LatLng }>(candidates: T[], target: LatLng): T | undefined {
  return candidates.reduce<T | undefined>(
    (best, c) => (!best || distanceMeters(c.position, target) < distanceMeters(best.position, target) ? c : best),
    undefined,
  );
}
