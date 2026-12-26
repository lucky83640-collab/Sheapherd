import type { HotSpot, LatLng, VigilanceCell, ViewKind } from "./api";

/** Présentation de chaque découpage : plus on est loin, plus le contour est net et la couleur franche. */
export const VIEW_STYLE: Record<ViewKind, { opacity: number; stroke: string; strokeWidth: number; legend: string | null; scope: string }> = {
  departement: { opacity: 1.6, stroke: "rgba(255,255,255,0.95)", strokeWidth: 1.5, legend: "Niveau courant par département", scope: "niveau courant du département" },
  intercommunalite: { opacity: 1.45, stroke: "rgba(255,255,255,0.8)", strokeWidth: 1, legend: "Niveau courant par intercommunalité", scope: "niveau courant de l'intercommunalité" },
  commune: { opacity: 1.3, stroke: "rgba(255,255,255,0.65)", strokeWidth: 0.8, legend: "Niveau courant par commune", scope: "niveau courant de la commune" },
  secteur: { opacity: 1.15, stroke: "rgba(255,255,255,0.45)", strokeWidth: 0.8, legend: "Moyenne par secteur de 1 km", scope: "moyenne du secteur" },
  cellule: { opacity: 1, stroke: "rgba(255,255,255,0.35)", strokeWidth: 1, legend: null, scope: "" },
};

/** Multiplie l'opacité d'une couleur « rgba(r, g, b, a) ». */
export const fade = (rgba: string, factor: number) =>
  rgba.replace(/([\d.]+)\)$/, (_m, a: string) => `${Math.min(0.75, Number(a) * factor).toFixed(2)})`);

export interface View {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

/**
 * Rectangle à charger : l'écran et 20 % de marge, pour que glisser la carte ne montre pas de bord vide.
 * De près, au moins ~300 m : le centre de la zone où l'on marche peut être hors de l'écran.
 */
export function boundsToLoad(v: View) {
  const lat = v.latitudeDelta / 2 + Math.max(0.0027, v.latitudeDelta * 0.2);
  const lng = v.longitudeDelta / 2 + Math.max(0.0037, v.longitudeDelta * 0.2);
  return {
    south: Math.max(-90, v.latitude - lat),
    north: Math.min(90, v.latitude + lat),
    west: Math.max(-180, v.longitude - lng),
    east: Math.min(180, v.longitude + lng),
  };
}

export interface MapLabel {
  key: string;
  text: string;
  position: LatLng;
  /** Niveau de la pastille, pour une ville qui a des zones élevées ; null pour un simple nom. */
  level: 3 | 4 | null;
}

/** Centre de gravité d'un contour. */
export function centroid(ring: LatLng[]): LatLng {
  const o = ring[0];
  let area = 0;
  let lat = 0;
  let lng = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = (a.lng - o.lng) * (b.lat - o.lat) - (b.lng - o.lng) * (a.lat - o.lat);
    area += cross;
    lat += (a.lat + b.lat - 2 * o.lat) * cross;
    lng += (a.lng + b.lng - 2 * o.lng) * cross;
  }
  return area === 0 ? o : { lat: o.lat + lat / (3 * area), lng: o.lng + lng / (3 * area) };
}

const MAX_LABELS = 20;
const LABEL_HEIGHT = 24;

/**
 * Noms à écrire sur la carte, sans qu'ils se chevauchent. Les villes signalées passent d'abord, puis les
 * départements ; ailleurs, le fond de carte donne déjà les noms.
 */
export function pickLabels(
  kind: ViewKind,
  cells: VigilanceCell[],
  hotSpots: HotSpot[],
  view: View,
  screen: { width: number; height: number },
): MapLabel[] {
  const candidates: MapLabel[] = hotSpots.map((h) => ({ key: `ville-${h.name}-${h.position.lat}`, text: h.name, position: h.position, level: h.level }));
  if (kind === "departement") {
    for (const c of cells) {
      // Seulement le morceau principal d'un département, pas ses îles.
      if (c.area && c.h3.endsWith("-0")) candidates.push({ key: c.h3, text: c.area, position: centroid(c.polygon), level: null });
    }
  }
  const placed: { x: number; y: number; half: number }[] = [];
  const out: MapLabel[] = [];
  for (const l of candidates) {
    const x = ((l.position.lng - view.longitude) / view.longitudeDelta + 0.5) * screen.width;
    const y = (0.5 - (l.position.lat - view.latitude) / view.latitudeDelta) * screen.height;
    if (x < 0 || x > screen.width || y < 0 || y > screen.height) continue;
    const half = l.text.length * 3.6 + 14;
    if (placed.some((p) => Math.abs(p.y - y) < LABEL_HEIGHT && Math.abs(p.x - x) < p.half + half)) continue;
    placed.push({ x, y, half });
    out.push(l);
    if (out.length === MAX_LABELS) break;
  }
  return out;
}
