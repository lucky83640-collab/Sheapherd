import type { LatLng } from "./api";

/** true si le point est à l'intérieur du polygone (lancer de rayon). Même algorithme que @sheapherd/core. */
export function pointInPolygon(point: LatLng, polygon: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses =
      a.lat > point.lat !== b.lat > point.lat &&
      point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (crosses) inside = !inside;
  }
  return inside;
}

const R = 6_371_000;
/** Distance en mètres entre deux points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Distance restante le long d'un tracé, depuis le point du tracé le plus proche de `from`. */
export function remainingDistance(path: LatLng[], from: LatLng | null): number {
  if (path.length < 2) return 0;
  let start = 0;
  if (from) {
    let best = Infinity;
    path.forEach((p, i) => {
      const d = distanceMeters(p, from);
      if (d < best) [best, start] = [d, i];
    });
  }
  let total = from && start < path.length ? distanceMeters(from, path[start]) : 0;
  for (let i = start + 1; i < path.length; i++) total += distanceMeters(path[i - 1], path[i]);
  return total;
}
