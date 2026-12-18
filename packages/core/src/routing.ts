import type { RouteResult, StreetGraph, StreetSegment } from "./types.js";

export interface SafetyWeights {
  /** Pénalité par niveau de danger (multiplicateur de la longueur). */
  danger: number;
  /** Bonus maximal pour une rue très fréquentée. */
  footfall: number;
  /** Bonus par caméra (plafonné par cameraCap). */
  camera: number;
  cameraCap: number;
  /** Pénalité d'une rue non éclairée la nuit. */
  unlitAtNight: number;
}

export const DEFAULT_WEIGHTS: SafetyWeights = {
  danger: 0.6,
  footfall: 0.35,
  camera: 0.08,
  cameraCap: 4,
  unlitAtNight: 0.5,
};

/**
 * Coût d'un tronçon : sa longueur multipliée par un facteur de sécurité.
 * Une rue fréquentée, filmée et éclairée coûte moins cher qu'une rue déserte dans une zone dangereuse,
 * donc l'itinéraire préfère la première même si elle est un peu plus longue.
 */
export function segmentCost(
  segment: StreetSegment,
  opts: { night?: boolean; weights?: SafetyWeights } = {},
): number {
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  let factor = 1;
  factor += w.danger * segment.dangerLevel;
  factor -= w.footfall * clamp01(segment.footfall);
  factor -= w.camera * Math.min(segment.cameras, w.cameraCap);
  if (opts.night && !segment.lit) factor += w.unlitAtNight;
  // Le facteur ne descend jamais sous 0.4 : un détour reste un détour.
  return segment.lengthMeters * Math.max(0.4, factor);
}

/**
 * Itinéraire le plus sûr entre deux nœuds (Dijkstra sur le coût de sécurité).
 * Les rues sont considérées à double sens pour un piéton.
 */
export function safestRoute(
  graph: StreetGraph,
  startId: string,
  endId: string,
  opts: { night?: boolean; weights?: SafetyWeights } = {},
): RouteResult | null {
  const adjacency = new Map<string, { to: string; seg: StreetSegment }[]>();
  for (const seg of graph.segments) {
    push(adjacency, seg.from, { to: seg.to, seg });
    push(adjacency, seg.to, { to: seg.from, seg });
  }
  if (!adjacency.has(startId) || !adjacency.has(endId)) return null;

  const dist = new Map<string, number>([[startId, 0]]);
  const prev = new Map<string, { node: string; seg: StreetSegment }>();
  const visited = new Set<string>();
  const queue: [number, string][] = [[0, startId]];

  while (queue.length > 0) {
    queue.sort((a, b) => a[0] - b[0]);
    const [cost, node] = queue.shift()!;
    if (visited.has(node)) continue;
    visited.add(node);
    if (node === endId) break;
    for (const { to, seg } of adjacency.get(node) ?? []) {
      const next = cost + segmentCost(seg, opts);
      if (next < (dist.get(to) ?? Infinity)) {
        dist.set(to, next);
        prev.set(to, { node, seg });
        queue.push([next, to]);
      }
    }
  }

  if (!dist.has(endId)) return null;

  const nodeIds = [endId];
  const segments: StreetSegment[] = [];
  let cur = endId;
  while (cur !== startId) {
    const p = prev.get(cur)!;
    segments.unshift(p.seg);
    nodeIds.unshift(p.node);
    cur = p.node;
  }
  const lengthMeters = segments.reduce((s, seg) => s + seg.lengthMeters, 0);
  const safetyCost = dist.get(endId)!;
  return {
    nodeIds,
    segmentIds: segments.map((s) => s.id),
    lengthMeters,
    safetyCost,
    safetyScore: routeSafetyScore(segments),
  };
}

/** Score de 0 à 100 : moyenne pondérée par la longueur de la sécurité de chaque tronçon. */
export function routeSafetyScore(segments: StreetSegment[]): number {
  const total = segments.reduce((s, seg) => s + seg.lengthMeters, 0);
  if (total === 0) return 100;
  const weighted = segments.reduce((s, seg) => {
    const segScore =
      100 -
      seg.dangerLevel * 20 +
      clamp01(seg.footfall) * 10 +
      Math.min(seg.cameras, 4) * 2.5 -
      (seg.lit ? 0 : 10);
    return s + Math.max(0, Math.min(100, segScore)) * seg.lengthMeters;
  }, 0);
  return Math.round(weighted / total);
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
