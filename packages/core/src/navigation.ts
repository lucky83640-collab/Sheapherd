import { distanceMeters } from "./geo.js";
import type { LatLng } from "./types.js";

/**
 * Navigation piétonne sur un vrai réseau de rues, avec trois profils :
 * - rapide : le plus court ;
 * - équilibré : accepte un petit détour pour éviter les passages à risque ;
 * - recommandé : privilégie nettement les rues éclairées (la nuit), fréquentées et filmées.
 *
 * Inspiré de Galbrun et al. (2014) : un petit détour suffit souvent à réduire nettement le risque,
 * et un seul passage sombre et isolé compte, d'où le suivi du « pire tronçon ».
 * Les détours s'expliquent par des facteurs concrets de la rue, jamais par une étiquette de quartier.
 */

export type RouteProfile = "rapide" | "equilibre" | "recommande";

export const PROFILE_LABELS: Record<RouteProfile, string> = {
  rapide: "Le plus rapide",
  equilibre: "Équilibré",
  recommande: "Recommandé",
};

/** Poids du risque dans le coût d'un tronçon (coût = longueur × (1 + α × risque)). */
export const PROFILE_ALPHA: Record<RouteProfile, number> = { rapide: 0, equilibre: 0.8, recommande: 2.5 };

/** Vitesse de marche en m/min (4,8 km/h). */
export const WALK_SPEED_M_PER_MIN = 80;

/** Graphe compact : sommets et tronçons dans des tableaux typés. */
export interface NavGraph {
  nodeLat: Float64Array;
  nodeLng: Float64Array;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeLength: Float32Array;
  /** Fréquentation estimée de 0 à 1. */
  edgeFootfall: Float32Array;
  /** 1 si éclairé la nuit, 0 sinon. */
  edgeLit: Uint8Array;
  /** Caméras connues à proximité. */
  edgeCameras: Uint8Array;
  /** Identifiants des caméras proches de chaque tronçon (pour ne compter chaque caméra qu'une fois). */
  edgeCameraIds?: number[][];
  /** Niveau de vigilance (0 à 4) de jour et de nuit. */
  edgeVigilanceDay: Uint8Array;
  edgeVigilanceNight: Uint8Array;
  /** true pour les grandes rues (primaire à tertiaire, rue piétonne). */
  edgeMainStreet: Uint8Array;
  /** Nom de la rue ou -1. */
  edgeName: Int32Array;
  names: string[];
  /** Géométrie de chaque tronçon, sommets de départ et d'arrivée compris. */
  edgeGeometry: LatLng[][];
  /** Liste d'adjacence (CSR) : voisins du sommet n dans adjEdge[adjOffset[n] .. adjOffset[n+1]]. */
  adjOffset: Int32Array;
  adjEdge: Int32Array;
}

/** Construit la liste d'adjacence (les rues sont à double sens pour un piéton). */
export function buildAdjacency(nodeCount: number, edgeFrom: Int32Array, edgeTo: Int32Array) {
  const degree = new Int32Array(nodeCount + 1);
  for (let e = 0; e < edgeFrom.length; e++) {
    degree[edgeFrom[e] + 1]++;
    degree[edgeTo[e] + 1]++;
  }
  for (let n = 0; n < nodeCount; n++) degree[n + 1] += degree[n];
  const adjOffset = degree.slice();
  const fill = degree.slice();
  const adjEdge = new Int32Array(edgeFrom.length * 2);
  for (let e = 0; e < edgeFrom.length; e++) {
    adjEdge[fill[edgeFrom[e]]++] = e;
    adjEdge[fill[edgeTo[e]]++] = e;
  }
  return { adjOffset, adjEdge };
}

/**
 * Risque d'un tronçon, de 0 (rue sûre) à ~2.
 * - vigilance de la cellule traversée : 0,2 par niveau ;
 * - la nuit, rue non éclairée : +0,6 ;
 * - rue peu fréquentée : jusqu'à +0,4 ;
 * - caméras : -0,03 par caméra, 3 au plus (effet faible, d'après la littérature).
 */
export function edgeRisk(g: NavGraph, e: number, night: boolean): number {
  const vig = night ? g.edgeVigilanceNight[e] : g.edgeVigilanceDay[e];
  let r = 0.2 * vig + 0.4 * (1 - g.edgeFootfall[e]) - 0.03 * Math.min(3, g.edgeCameras[e]);
  if (night && !g.edgeLit[e]) r += 0.6;
  return Math.max(0, r);
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const k = this.keys;
    const v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] {
    const k = this.keys;
    const v = this.vals;
    const top: [number, number] = [k[0], v[0]];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= k.length) break;
        const c = l + 1 < k.length && k[l + 1] < k[l] ? l + 1 : l;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

/** Sommet le plus proche d'un point (recherche linéaire ; voir NodeIndex pour un index spatial). */
export function nearestNode(g: NavGraph, p: LatLng): { node: number; distance: number } {
  let best = -1;
  let bestD = Infinity;
  for (let n = 0; n < g.nodeLat.length; n++) {
    const d = distanceMeters(p, { lat: g.nodeLat[n], lng: g.nodeLng[n] });
    if (d < bestD) [best, bestD] = [n, d];
  }
  return { node: best, distance: bestD };
}

/** A* : renvoie la liste des tronçons du chemin, ou null. L'heuristique (distance à vol d'oiseau) reste admissible car le coût ≥ la longueur. */
export function shortestPath(g: NavGraph, start: number, end: number, alpha: number, night: boolean): number[] | null {
  const n = g.nodeLat.length;
  const cost = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const target = { lat: g.nodeLat[end], lng: g.nodeLng[end] };
  const h = (v: number) => distanceMeters({ lat: g.nodeLat[v], lng: g.nodeLng[v] }, target);
  const heap = new MinHeap();
  cost[start] = 0;
  heap.push(h(start), start);
  while (heap.size > 0) {
    const [, v] = heap.pop();
    if (closed[v]) continue;
    if (v === end) break;
    closed[v] = 1;
    for (let i = g.adjOffset[v]; i < g.adjOffset[v + 1]; i++) {
      const e = g.adjEdge[i];
      const w = g.edgeFrom[e] === v ? g.edgeTo[e] : g.edgeFrom[e];
      if (closed[w]) continue;
      const c = cost[v] + g.edgeLength[e] * (1 + alpha * edgeRisk(g, e, night));
      if (c < cost[w]) {
        cost[w] = c;
        prevEdge[w] = e;
        heap.push(c + h(w), w);
      }
    }
  }
  if (start !== end && prevEdge[end] === -1) return null;
  const path: number[] = [];
  for (let v = end; v !== start; ) {
    const e = prevEdge[v];
    path.push(e);
    v = g.edgeFrom[e] === v ? g.edgeTo[e] : g.edgeFrom[e];
  }
  return path.reverse();
}

export interface PlannedRoute {
  /** Premier profil qui a donné ce tracé. */
  profile: RouteProfile;
  /** Tous les profils qui donnent ce tracé (un tracé peut être à la fois le plus rapide et le recommandé). */
  profiles: RouteProfile[];
  label: string;
  lengthMeters: number;
  durationMinutes: number;
  positions: LatLng[];
  /** Part de la longueur éclairée (0 à 1). */
  litShare: number;
  /** Part de la longueur sur de grandes rues. */
  mainStreetShare: number;
  /** Caméras connues le long du trajet. */
  cameras: number;
  /** Score de 0 à 100 (plus haut = plus sûr), moyenne pondérée par la longueur. */
  safetyScore: number;
  /** Tronçon le plus exposé (≥ 20 m), pour le signaler à l'utilisatrice. */
  worst: { name: string | null; lengthMeters: number; reasons: string[]; positions: LatLng[] } | null;
  /** Raisons concrètes du tracé, à afficher. */
  reasons: string[];
  edges: number[];
}

/** Calcule les trois itinéraires ; les doublons (même tracé) sont fusionnés. */
export function planRoutes(g: NavGraph, from: LatLng, to: LatLng, night: boolean, snap = nearestNode): PlannedRoute[] {
  const a = snap(g, from).node;
  const b = snap(g, to).node;
  const routes: PlannedRoute[] = [];
  for (const profile of ["rapide", "equilibre", "recommande"] as RouteProfile[]) {
    const path = shortestPath(g, a, b, PROFILE_ALPHA[profile], night);
    if (!path) return [];
    const key = path.join(",");
    const same = routes.find((r) => r.edges.join(",") === key);
    if (same) {
      // Même tracé : on le signale dans l'étiquette, par ex. « Le plus rapide · recommandé ».
      same.profiles.push(profile);
      if (profile === "recommande") same.label = `${PROFILE_LABELS[same.profile]} · recommandé`;
      continue;
    }
    routes.push(describe(g, path, a, profile, night));
  }
  const fastest = routes[0];
  for (const r of routes.slice(1)) {
    const extra = Math.round(r.lengthMeters - fastest.lengthMeters);
    const extraMin = Math.max(1, Math.round(r.durationMinutes - fastest.durationMinutes));
    if (extra > 0) r.reasons.unshift(`${extraMin} min de plus que le plus rapide (+${extra} m)`);
  }
  return routes;
}

function describe(g: NavGraph, path: number[], start: number, profile: RouteProfile, night: boolean): PlannedRoute {
  const positions: LatLng[] = [{ lat: g.nodeLat[start], lng: g.nodeLng[start] }];
  let length = 0;
  let lit = 0;
  let main = 0;
  const cameraIds = new Set<number>();
  let scoreSum = 0;
  let worstE = -1;
  let worstRisk = -1;
  let v = start;
  for (const e of path) {
    const forward = g.edgeFrom[e] === v;
    const geom = forward ? g.edgeGeometry[e] : [...g.edgeGeometry[e]].reverse();
    positions.push(...geom.slice(1));
    v = forward ? g.edgeTo[e] : g.edgeFrom[e];
    const len = g.edgeLength[e];
    length += len;
    if (g.edgeLit[e]) lit += len;
    if (g.edgeMainStreet[e]) main += len;
    for (const id of g.edgeCameraIds?.[e] ?? []) cameraIds.add(id);
    const risk = edgeRisk(g, e, night);
    scoreSum += len * Math.max(0, 100 - 45 * risk);
    if (len >= 20 && risk > worstRisk) [worstE, worstRisk] = [e, risk];
  }
  const cameras = cameraIds.size;
  const share = (x: number) => (length > 0 ? Math.round((x / length) * 100) / 100 : 0);
  const reasons: string[] = [];
  if (night) reasons.push(`${Math.round(share(lit) * 100)} % du trajet éclairé`);
  reasons.push(`${Math.round(share(main) * 100)} % sur de grandes rues fréquentées`);
  if (cameras > 0) reasons.push(`${cameras} caméra${cameras > 1 ? "s" : ""} connue${cameras > 1 ? "s" : ""} sur le trajet`);

  let worst: PlannedRoute["worst"] = null;
  if (worstE >= 0 && worstRisk >= 0.5) {
    const why: string[] = [];
    if (night && !g.edgeLit[worstE]) why.push("peu éclairé");
    if (g.edgeFootfall[worstE] < 0.35) why.push("peu fréquenté");
    const vig = night ? g.edgeVigilanceNight[worstE] : g.edgeVigilanceDay[worstE];
    if (vig >= 3) why.push("vigilance élevée");
    worst = {
      name: g.edgeName[worstE] >= 0 ? g.names[g.edgeName[worstE]] : null,
      lengthMeters: Math.round(g.edgeLength[worstE]),
      reasons: why,
      positions: g.edgeGeometry[worstE],
    };
  }
  return {
    profile,
    profiles: [profile],
    label: PROFILE_LABELS[profile],
    lengthMeters: Math.round(length),
    durationMinutes: Math.max(1, Math.round(length / WALK_SPEED_M_PER_MIN)),
    positions,
    litShare: share(lit),
    mainStreetShare: share(main),
    cameras,
    safetyScore: length > 0 ? Math.round(scoreSum / length) : 100,
    worst,
    reasons,
    edges: path,
  };
}
