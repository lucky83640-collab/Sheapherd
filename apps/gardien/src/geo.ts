import type { LatLng } from "./api";

const R = 6_371_000;
/** Distance en mètres entre deux points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Point du tracé le plus proche de `from` et distance qui l'en sépare. */
export function nearestOnPath(path: LatLng[], from: LatLng): { index: number; distance: number } {
  let best = { index: 0, distance: Infinity };
  path.forEach((p, index) => {
    const distance = distanceMeters(p, from);
    if (distance < best.distance) best = { index, distance };
  });
  return best;
}

/** Distance restante le long d'un tracé, depuis le point du tracé le plus proche de `from`. */
export function remainingDistance(path: LatLng[], from: LatLng): number {
  if (path.length === 0) return 0;
  const { index, distance } = nearestOnPath(path, from);
  let total = distance;
  for (let i = index + 1; i < path.length; i++) total += distanceMeters(path[i - 1], path[i]);
  return total;
}

export const formatDistance = (m: number) =>
  m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;

export const formatRadius = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toString().replace(".", ",")} km`);
