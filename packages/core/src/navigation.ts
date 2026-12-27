import { distanceMeters } from "./geo.js";
import { buildSteps, type GuidancePart, type RouteStep } from "./guidance.js";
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
export const PROFILE_ALPHA: Record<RouteProfile, number> = { rapide: 0, equilibre: 1.2, recommande: 4 };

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
  /** Éclairage la nuit : LIT_NO, LIT_YES ou LIT_UNKNOWN. On n'affirme jamais qu'une rue est éclairée sans donnée. */
  edgeLit: Uint8Array;
  /** Caméras connues à proximité. */
  edgeCameras: Uint8Array;
  /** Identifiants des caméras proches de chaque tronçon (pour ne compter chaque caméra qu'une fois). */
  edgeCameraIds?: Map<number, number[]>;
  /** Combinaison de EDGE_FAST_ROAD, EDGE_CLOSED_AT_NIGHT, EDGE_IN_PARK et de la densité de lampadaires (`lampLevel`). */
  edgeFlags?: Uint8Array;
  /** Niveau de vigilance (0 à 4) de jour et de nuit, VIGILANCE_UNKNOWN sans données officielles. */
  edgeVigilanceDay: Uint8Array;
  edgeVigilanceNight: Uint8Array;
  /** true pour les grandes rues (primaire à tertiaire, rue piétonne). */
  edgeMainStreet: Uint8Array;
  /** Nom de la rue ou -1. */
  edgeName: Int32Array;
  names: string[];
  /**
   * Points intermédiaires de tous les tronçons, en 1e-5 degré [lat, lng, lat, lng…] : ceux du tronçon e vont de
   * geomOffset[e] à geomOffset[e + 1]. Tableaux typés, car un réseau de grande ville compte des millions de points.
   */
  geomCoords: Int32Array;
  geomOffset: Int32Array;
  /** Liste d'adjacence (CSR) : voisins du sommet n dans adjEdge[adjOffset[n] .. adjOffset[n+1]]. */
  adjOffset: Int32Array;
  adjEdge: Int32Array;
}

export const LIT_NO = 0;
export const LIT_YES = 1;
export const LIT_UNKNOWN = 2;
export const VIGILANCE_UNKNOWN = 255;
/** Route rapide (70 km/h ou plus) sans trottoir. */
export const EDGE_FAST_ROAD = 4;
/** Parc, cimetière ou passage fermé la nuit : jamais emprunté la nuit. */
export const EDGE_CLOSED_AT_NIGHT = 8;
/** Parc dont les horaires ne sont pas connus. */
export const EDGE_IN_PARK = 16;

/**
 * Densité de lampadaires le long d'une rue éclairée : 0 non mesurée, puis une marche tous les
 * 1,5 lampadaire pour 100 m, de 1 (moins de 1,5) à 7 (9 ou plus). Les deux trottoirs comptent.
 */
export const lampLevel = (g: NavGraph, e: number) => (g.edgeFlags ? g.edgeFlags[e] >> 5 : 0);
/** Risque ajouté la nuit dans une rue éclairée, selon la densité de lampadaires. */
const lampRisk = (level: number) => (level === 0 ? 0.3 : 0.1 * (7 - level));

/** Géométrie d'un tronçon, sommets de départ et d'arrivée compris. */
export function edgeGeometry(g: NavGraph, e: number): LatLng[] {
  const out: LatLng[] = [{ lat: g.nodeLat[g.edgeFrom[e]], lng: g.nodeLng[g.edgeFrom[e]] }];
  for (let i = g.geomOffset[e]; i < g.geomOffset[e + 1]; i += 2) {
    out.push({ lat: g.geomCoords[i] / 1e5, lng: g.geomCoords[i + 1] / 1e5 });
  }
  out.push({ lat: g.nodeLat[g.edgeTo[e]], lng: g.nodeLng[g.edgeTo[e]] });
  return out;
}

const hasFlag = (g: NavGraph, e: number, flag: number) => g.edgeFlags !== undefined && (g.edgeFlags[e] & flag) !== 0;

/** true si le tronçon est ouvert à cette heure. */
export const edgeOpen = (g: NavGraph, e: number, night: boolean) => !night || !hasFlag(g, e, EDGE_CLOSED_AT_NIGHT);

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
 * Risque d'un tronçon, de 0 (rue sûre) à ~2,9.
 * - vigilance de la cellule traversée : 0,2 par niveau (0,3 sans données : ni sûre, ni signalée) ;
 * - la nuit, éclairage : de 0 (9 lampadaires ou plus pour 100 m) à +0,6 (moins de 1,5), +0,3 si la rue est éclairée
 *   sans que les lampadaires soient comptés, +0,7 si l'éclairage n'est pas renseigné, +1 sans éclairage ;
 * - la nuit, parc aux horaires inconnus : +0,2 ;
 * - route rapide sans trottoir : +0,5, de jour comme de nuit ;
 * - type de rue, faute de comptages de passants : jusqu'à +0,15 pour une voie sans doute déserte ;
 * - caméras : +0,36 sans caméra connue, 0,12 de moins par caméra, 3 au plus.
 */
export function edgeRisk(g: NavGraph, e: number, night: boolean): number {
  const vig = night ? g.edgeVigilanceNight[e] : g.edgeVigilanceDay[e];
  let r = (vig === VIGILANCE_UNKNOWN ? 0.3 : 0.2 * vig) + 0.15 * (1 - g.edgeFootfall[e]) + 0.12 * (3 - Math.min(3, g.edgeCameras[e]));
  if (night) {
    if (g.edgeLit[e] === LIT_NO) r += 1;
    else if (g.edgeLit[e] === LIT_UNKNOWN) r += 0.7;
    else r += lampRisk(lampLevel(g, e));
    if (hasFlag(g, e, EDGE_IN_PARK)) r += 0.2;
  }
  if (hasFlag(g, e, EDGE_FAST_ROAD)) r += 0.5;
  return r;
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

/** Point d'une rue le plus proche d'une position. */
export interface EdgeSnap {
  edge: number;
  /** Position le long du tronçon, de 0 (edgeFrom) à 1 (edgeTo). */
  t: number;
  point: LatLng;
  /** Distance entre la position et la rue, en mètres. */
  distance: number;
}

/** Projette un point sur un tronçon. */
export function snapToEdge(g: NavGraph, edge: number, p: LatLng): EdgeSnap {
  const geom = edgeGeometry(g, edge);
  const cos = Math.cos((p.lat * Math.PI) / 180);
  let best: EdgeSnap = { edge, t: 0, point: geom[0], distance: distanceMeters(p, geom[0]) };
  let bestAlong = 0;
  let along = 0;
  for (let i = 1; i < geom.length; i++) {
    const a = geom[i - 1];
    const b = geom[i];
    const segment = distanceMeters(a, b);
    const dx = (b.lng - a.lng) * cos;
    const dy = b.lat - a.lat;
    const d2 = dx * dx + dy * dy;
    const u = d2 > 0 ? Math.min(1, Math.max(0, ((p.lng - a.lng) * cos * dx + (p.lat - a.lat) * dy) / d2)) : 0;
    const point = { lat: a.lat + dy * u, lng: a.lng + (b.lng - a.lng) * u };
    const distance = distanceMeters(p, point);
    if (distance < best.distance) {
      best = { edge, t: 0, point, distance };
      bestAlong = along + segment * u;
    }
    along += segment;
  }
  best.t = along > 0 ? bestAlong / along : 0;
  return best;
}

/** Rue la plus proche d'un point (recherche linéaire ; le serveur utilise un index spatial). */
export function nearestEdge(g: NavGraph, p: LatLng, night = false): EdgeSnap {
  let best: EdgeSnap | null = null;
  for (let e = 0; e < g.edgeFrom.length; e++) {
    if (!edgeOpen(g, e, night)) continue;
    const s = snapToEdge(g, e, p);
    if (!best || s.distance < best.distance) best = s;
  }
  return best!;
}

/** Portion d'un tronçon parcourue de t0 à t1 (t0 > t1 : dans le sens inverse de sa géométrie). */
export interface PathPart {
  edge: number;
  t0: number;
  t1: number;
}

/**
 * A* entre deux points situés sur des rues (pas forcément à un carrefour), ou null.
 * L'heuristique (distance à vol d'oiseau) reste admissible car le coût est au moins égal à la longueur.
 */
export function shortestPath(g: NavGraph, start: EdgeSnap, end: EdgeSnap, alpha: number, night: boolean): PathPart[] | null {
  const n = g.nodeLat.length;
  const cost = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const h = (v: number) => distanceMeters({ lat: g.nodeLat[v], lng: g.nodeLng[v] }, end.point);
  const edgeCost = (e: number) => (edgeOpen(g, e, night) ? g.edgeLength[e] * (1 + alpha * edgeRisk(g, e, night)) : Infinity);
  const heap = new MinHeap();
  const seed = (v: number, c: number) => {
    if (c >= cost[v]) return;
    cost[v] = c;
    heap.push(c + h(v), v);
  };
  const startCost = edgeCost(start.edge);
  seed(g.edgeFrom[start.edge], startCost * start.t);
  seed(g.edgeTo[start.edge], startCost * (1 - start.t));

  // Meilleure arrivée connue : par un bout du tronçon d'arrivée (sommet), ou directement si c'est la même rue (-1).
  const endCost = edgeCost(end.edge);
  let best = start.edge === end.edge ? endCost * Math.abs(end.t - start.t) : Infinity;
  let bestNode = -1;
  while (heap.size > 0) {
    const [key, v] = heap.pop();
    if (key >= best) break;
    if (closed[v]) continue;
    closed[v] = 1;
    if (v === g.edgeFrom[end.edge] && cost[v] + endCost * end.t < best) [best, bestNode] = [cost[v] + endCost * end.t, v];
    if (v === g.edgeTo[end.edge] && cost[v] + endCost * (1 - end.t) < best) [best, bestNode] = [cost[v] + endCost * (1 - end.t), v];
    for (let i = g.adjOffset[v]; i < g.adjOffset[v + 1]; i++) {
      const e = g.adjEdge[i];
      const w = g.edgeFrom[e] === v ? g.edgeTo[e] : g.edgeFrom[e];
      if (closed[w]) continue;
      const c = cost[v] + edgeCost(e);
      if (c < cost[w]) {
        cost[w] = c;
        prevEdge[w] = e;
        heap.push(c + h(w), w);
      }
    }
  }
  if (best === Infinity) return null;
  if (bestNode === -1) return [{ edge: start.edge, t0: start.t, t1: end.t }];

  const parts: PathPart[] = [{ edge: end.edge, t0: g.edgeFrom[end.edge] === bestNode ? 0 : 1, t1: end.t }];
  let v = bestNode;
  while (prevEdge[v] !== -1) {
    const e = prevEdge[v];
    const forward = g.edgeTo[e] === v;
    parts.push({ edge: e, t0: forward ? 0 : 1, t1: forward ? 1 : 0 });
    v = forward ? g.edgeFrom[e] : g.edgeTo[e];
  }
  parts.push({ edge: start.edge, t0: start.t, t1: g.edgeTo[start.edge] === v ? 1 : 0 });
  // Départ ou arrivée pile à un carrefour : morceau de longueur nulle.
  const real = parts.reverse().filter((p) => g.edgeLength[p.edge] * Math.abs(p.t1 - p.t0) > 0.5);
  return real.length > 0 ? real : [{ edge: start.edge, t0: start.t, t1: start.t }];
}

/** Géométrie d'une portion de tronçon, dans le sens de la marche. */
function partGeometry(g: NavGraph, { edge, t0, t1 }: PathPart): LatLng[] {
  const geom = edgeGeometry(g, edge);
  const cumulative = [0];
  for (let i = 1; i < geom.length; i++) cumulative.push(cumulative[i - 1] + distanceMeters(geom[i - 1], geom[i]));
  const total = cumulative[geom.length - 1];
  const at = (t: number): LatLng => {
    if (t <= 0) return geom[0];
    if (t >= 1) return geom[geom.length - 1];
    let i = 1;
    while (i < geom.length - 1 && cumulative[i] < t * total) i++;
    const u = (t * total - cumulative[i - 1]) / (cumulative[i] - cumulative[i - 1] || 1);
    const [a, b] = [geom[i - 1], geom[i]];
    return { lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u };
  };
  const [lo, hi] = t0 <= t1 ? [t0, t1] : [t1, t0];
  const inside = geom.filter((_, i) => cumulative[i] > lo * total && cumulative[i] < hi * total);
  const points = [at(lo), ...inside, at(hi)];
  return t0 <= t1 ? points : points.reverse();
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
  /** Part de la longueur dont on sait qu'elle est éclairée (0 à 1). */
  litShare: number;
  /** Part de la longueur dont l'éclairage n'est pas renseigné. */
  litUnknownShare: number;
  /** Longueur sur des routes rapides sans trottoir, en mètres. */
  fastRoadMeters: number;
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
  /** Indications de rue, du départ à l'arrivée. */
  steps: RouteStep[];
  parts: PathPart[];
}

/** Calcule les trois itinéraires ; les doublons (même tracé) sont fusionnés. */
export function planRoutes(
  g: NavGraph,
  from: LatLng,
  to: LatLng,
  night: boolean,
  snap: (g: NavGraph, p: LatLng, night: boolean) => EdgeSnap = nearestEdge,
): PlannedRoute[] {
  const a = snap(g, from, night);
  const b = snap(g, to, night);
  const keyOf = (parts: PathPart[]) => parts.map((p) => `${p.edge}:${p.t1 >= p.t0 ? 1 : 0}`).join(",");
  const routes: PlannedRoute[] = [];
  for (const profile of ["rapide", "equilibre", "recommande"] as RouteProfile[]) {
    const path = shortestPath(g, a, b, PROFILE_ALPHA[profile], night);
    if (!path) return [];
    const key = keyOf(path);
    const same = routes.find((r) => keyOf(r.parts) === key);
    if (same) {
      // Même tracé : on le signale dans l'étiquette, par ex. « Le plus rapide · recommandé ».
      same.profiles.push(profile);
      if (profile === "recommande") same.label = `${PROFILE_LABELS[same.profile]} · recommandé`;
      continue;
    }
    routes.push(describe(g, path, profile, night));
  }
  const fastest = routes[0];
  for (const r of routes.slice(1)) {
    const extra = Math.round(r.lengthMeters - fastest.lengthMeters);
    const extraMin = Math.max(1, Math.round(r.durationMinutes - fastest.durationMinutes));
    if (extra > 0) r.reasons.unshift(`${extraMin} min de plus que le plus rapide (+${extra} m)`);
  }
  return routes;
}

function describe(g: NavGraph, path: PathPart[], profile: RouteProfile, night: boolean): PlannedRoute {
  const positions: LatLng[] = [];
  const guidance: GuidancePart[] = [];
  let length = 0;
  let lit = 0;
  let litUnknown = 0;
  let fastRoad = 0;
  let main = 0;
  const cameraIds = new Set<number>();
  let scoreSum = 0;
  let worstPart: { part: PathPart; geometry: LatLng[]; length: number } | null = null;
  let worstRisk = -1;
  for (const part of path) {
    const e = part.edge;
    const geometry = partGeometry(g, part);
    positions.push(...(positions.length > 0 ? geometry.slice(1) : geometry));
    // Carrefour au début du morceau : au moins 3 tronçons s'y rejoignent.
    const node = part.t0 <= 0 ? g.edgeFrom[e] : part.t0 >= 1 ? g.edgeTo[e] : -1;
    guidance.push({
      name: g.edgeName[e] >= 0 ? g.names[g.edgeName[e]] : null,
      geometry,
      choiceAtStart: node >= 0 && g.adjOffset[node + 1] - g.adjOffset[node] > 2,
    });
    const len = g.edgeLength[e] * Math.abs(part.t1 - part.t0);
    length += len;
    if (g.edgeLit[e] === LIT_YES) lit += len;
    else if (g.edgeLit[e] === LIT_UNKNOWN) litUnknown += len;
    if (hasFlag(g, e, EDGE_FAST_ROAD)) fastRoad += len;
    if (g.edgeMainStreet[e]) main += len;
    for (const id of g.edgeCameraIds?.get(e) ?? []) cameraIds.add(id);
    const risk = edgeRisk(g, e, night);
    scoreSum += len * Math.max(0, 100 - 35 * risk);
    if (len >= 20 && risk > worstRisk) {
      worstPart = { part, geometry, length: len };
      worstRisk = risk;
    }
  }
  const cameras = cameraIds.size;
  const share = (x: number) => (length > 0 ? Math.round((x / length) * 100) / 100 : 0);
  const reasons: string[] = [];
  if (night) {
    if (share(litUnknown) < 1) reasons.push(`${Math.round(share(lit) * 100)} % du trajet éclairé`);
    if (share(litUnknown) >= 0.05) reasons.push(`Éclairage non renseigné sur ${Math.round(share(litUnknown) * 100)} % du trajet`);
  }
  if (fastRoad >= 20) reasons.push(`${Math.round(fastRoad)} m sur une route rapide sans trottoir`);
  reasons.push(`${Math.round(share(main) * 100)} % sur de grandes rues fréquentées`);
  if (cameras > 0) reasons.push(`${cameras} caméra${cameras > 1 ? "s" : ""} connue${cameras > 1 ? "s" : ""} sur le trajet`);

  let worst: PlannedRoute["worst"] = null;
  if (worstPart && worstRisk >= 1) {
    const worstE = worstPart.part.edge;
    const why: string[] = [];
    if (hasFlag(g, worstE, EDGE_FAST_ROAD)) why.push("route rapide sans trottoir");
    if (night && g.edgeLit[worstE] === LIT_NO) why.push("peu éclairé");
    if (night && g.edgeLit[worstE] === LIT_UNKNOWN) why.push("éclairage non renseigné");
    if (night && g.edgeLit[worstE] === LIT_YES && [1, 2].includes(lampLevel(g, worstE))) why.push("lampadaires espacés");
    if (g.edgeFootfall[worstE] < 0.35) why.push("peu fréquenté");
    const vig = night ? g.edgeVigilanceNight[worstE] : g.edgeVigilanceDay[worstE];
    if (vig >= 3 && vig !== VIGILANCE_UNKNOWN) why.push("vigilance élevée");
    worst = {
      name: g.edgeName[worstE] >= 0 ? g.names[g.edgeName[worstE]] : null,
      lengthMeters: Math.round(worstPart.length),
      reasons: why,
      positions: worstPart.geometry,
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
    litUnknownShare: share(litUnknown),
    fastRoadMeters: Math.round(fastRoad),
    mainStreetShare: share(main),
    cameras,
    safetyScore: length > 0 ? Math.round(scoreSum / length) : 100,
    worst,
    reasons,
    steps: buildSteps(guidance),
    parts: path,
  };
}
