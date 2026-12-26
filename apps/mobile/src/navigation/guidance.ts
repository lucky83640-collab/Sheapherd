import type { LatLng, PlannedRoute, RouteProfile, RouteStep } from "../api";
import { distanceMeters } from "../geo";

/** Suivi d'un trajet : fonctions pures, testées dans apps/mobile/test. */

export interface Progress {
  /** Distance parcourue le long du tracé, en mètres. */
  along: number;
  /** Distance entre la position et le tracé, en mètres. */
  offset: number;
  /** Distance restante le long du tracé, en mètres. */
  remaining: number;
}

/** On cherche d'abord autour de la dernière position connue : un tracé peut repasser près de lui-même. */
const WINDOW_BACK_M = 60;
const WINDOW_AHEAD_M = 250;
const WINDOW_OFFSET_M = 25;

/** Place une position sur le tracé. `last` : distance parcourue à la position précédente, ou null. */
export function progressOn(path: LatLng[], position: LatLng, last: number | null = null): Progress {
  if (path.length === 0) return { along: 0, offset: Infinity, remaining: 0 };
  const cos = Math.cos((position.lat * Math.PI) / 180);
  let total = 0;
  let best = { along: 0, offset: distanceMeters(position, path[0]) };
  let near: { along: number; offset: number } | null = null;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const length = distanceMeters(a, b);
    const dx = (b.lng - a.lng) * cos;
    const dy = b.lat - a.lat;
    const d2 = dx * dx + dy * dy;
    const t = d2 > 0 ? Math.min(1, Math.max(0, ((position.lng - a.lng) * cos * dx + (position.lat - a.lat) * dy) / d2)) : 0;
    const offset = distanceMeters(position, { lat: a.lat + dy * t, lng: a.lng + (b.lng - a.lng) * t });
    const along = total + length * t;
    if (offset < best.offset) best = { along, offset };
    if (last !== null && along >= last - WINDOW_BACK_M && along <= last + WINDOW_AHEAD_M && (!near || offset < near.offset)) {
      near = { along, offset };
    }
    total += length;
  }
  const chosen = near && near.offset <= WINDOW_OFFSET_M ? near : best;
  return { ...chosen, remaining: Math.max(0, total - chosen.along) };
}

/** Une étape reste affichée jusqu'à quelques mètres après le carrefour. */
const STEP_PASSED_M = 8;

/** Prochaine indication, avec la distance qui en sépare. null si le serveur n'a pas fourni d'étapes. */
export function nextStep(steps: RouteStep[] | undefined, along: number): { step: RouteStep; inMeters: number } | null {
  if (!steps || steps.length === 0) return null;
  const step = steps.find((s) => s.atMeters + STEP_PASSED_M > along) ?? steps[steps.length - 1];
  return { step, inMeters: Math.max(0, step.atMeters - along) };
}

/** « Maintenant », « Dans 80 m », « Dans 1,2 km ». */
export function formatStepDistance(meters: number): string {
  if (meters < 15) return "Maintenant";
  if (meters < 1000) return `Dans ${Math.round(meters / 10) * 10} m`;
  return `Dans ${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

/**
 * Détection d'écart. Le GPS saute souvent de 10 à 20 m entre les immeubles : on attend donc plusieurs
 * positions franchement hors du tracé avant de recalculer.
 */
const OFF_ROUTE_M = 30;
const OFF_ROUTE_FIXES = 3;
const OFF_ROUTE_MS = 4000;
/** Une position moins précise que cela ne prouve rien. */
const MAX_ACCURACY_M = 50;
const ACCURACY_MARGIN_M = 15;

export interface OffRouteState {
  /** true une fois que la personne a rejoint le tracé. */
  joined: boolean;
  /** Plus petite distance au tracé tant qu'il n'est pas rejoint (départ depuis une cour, un parc…). */
  approach: number;
  fixes: number;
  since: number;
  lastTimestamp: number;
  off: boolean;
}

export const initialOffRoute: OffRouteState = {
  joined: false,
  approach: Infinity,
  fixes: 0,
  since: 0,
  lastTimestamp: 0,
  off: false,
};

export function updateOffRoute(
  state: OffRouteState,
  fix: { offset: number; accuracy: number | null; timestamp: number },
): OffRouteState {
  // La boussole met aussi la position à jour, avec le même horodatage : ce n'est pas un nouveau point GPS.
  if (fix.timestamp <= state.lastTimestamp) return state;
  const accuracy = fix.accuracy ?? 0;
  if (accuracy > MAX_ACCURACY_M) return { ...state, lastTimestamp: fix.timestamp };

  const threshold = Math.max(OFF_ROUTE_M, accuracy + ACCURACY_MARGIN_M);
  const joined = state.joined || fix.offset <= OFF_ROUTE_M;
  const approach = Math.min(state.approach, fix.offset);
  // Tant que le tracé n'est pas rejoint, seul le fait de s'en éloigner compte.
  const limit = joined ? threshold : approach + threshold;
  if (fix.offset <= limit) return { joined, approach, fixes: 0, since: 0, lastTimestamp: fix.timestamp, off: false };

  const since = state.fixes === 0 ? fix.timestamp : state.since;
  const fixes = state.fixes + 1;
  const off = state.off || (fixes >= OFF_ROUTE_FIXES && fix.timestamp - since >= OFF_ROUTE_MS);
  return { joined, approach, fixes, since, lastTimestamp: fix.timestamp, off };
}

/** Profil à garder pendant la navigation : le plus sûr de ceux que ce tracé représente. */
export function profileOf(route: PlannedRoute): RouteProfile {
  return (["recommande", "equilibre", "rapide"] as const).find((p) => route.profiles.includes(p)) ?? route.profile;
}

/** Tracé du profil demandé dans une nouvelle réponse du serveur. */
export function routeIndexFor(routes: PlannedRoute[], profile: RouteProfile): number {
  return routes.findIndex((r) => r.profiles.includes(profile));
}

/** Attente avant un nouvel essai quand le serveur ne répond pas : 5, 10, 20 puis 30 s. */
export const retryDelay = (failures: number) => Math.min(30_000, 5000 * 2 ** Math.max(0, failures - 1));
