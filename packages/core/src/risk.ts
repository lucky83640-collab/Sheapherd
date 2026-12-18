import { pointInPolygon } from "./geo.js";
import type { DangerLevel, Incident, IncidentCategory, LatLng, Zone } from "./types.js";

/** Poids de chaque catégorie dans le score de danger. */
export const CATEGORY_WEIGHT: Record<IncidentCategory, number> = {
  agression: 3,
  harcelement: 2.5,
  vol: 2,
  pickpocket: 1.5,
  eclairage_defaillant: 1,
  autre: 1,
};

/** Demi-vie d'un incident : son poids est divisé par 2 tous les 90 jours. */
export const HALF_LIFE_DAYS = 90;

/** Poids d'un incident, en tenant compte de sa catégorie, sa gravité, son ancienneté et sa vérification. */
export function incidentWeight(incident: Incident, now: Date = new Date()): number {
  const ageDays = Math.max(0, (now.getTime() - new Date(incident.reportedAt).getTime()) / 86_400_000);
  const decay = Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
  const trust = incident.verified ? 1 : 0.5;
  return CATEGORY_WEIGHT[incident.category] * incident.severity * decay * trust;
}

/** Convertit un score de 0 à 100 en niveau de danger de 0 à 4. */
export function scoreToLevel(score: number): DangerLevel {
  if (score >= 80) return 4;
  if (score >= 55) return 3;
  if (score >= 30) return 2;
  if (score >= 10) return 1;
  return 0;
}

/**
 * Calcule le score et le niveau de danger d'une zone à partir des incidents qui s'y trouvent.
 * `saturation` est la somme de poids à partir de laquelle le score atteint ~100.
 */
export function scoreZone(
  zone: Omit<Zone, "score" | "dangerLevel" | "incidentCount">,
  incidents: Incident[],
  now: Date = new Date(),
  saturation = 60,
): Zone {
  const inside = incidents.filter((i) => pointInPolygon(i.position, zone.polygon));
  const total = inside.reduce((sum, i) => sum + incidentWeight(i, now), 0);
  // Courbe exponentielle : croît vite au début puis plafonne à 100.
  const score = Math.round(100 * (1 - Math.exp(-total / (saturation / 3))));
  return { ...zone, score, dangerLevel: scoreToLevel(score), incidentCount: inside.length };
}

/** Renvoie la zone la plus dangereuse contenant le point, ou undefined. */
export function zoneAt(point: LatLng, zones: Zone[]): Zone | undefined {
  return zones
    .filter((z) => pointInPolygon(point, z.polygon))
    .sort((a, b) => b.score - a.score)[0];
}

export const DANGER_LABELS: Record<DangerLevel, string> = {
  0: "Sûr",
  1: "Vigilance faible",
  2: "Vigilance",
  3: "Dangereux",
  4: "Très dangereux",
};
