import type { LatLng } from "./api";

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
/** Hauteur du centre du soleil à son lever et à son coucher (réfraction et rayon du disque compris). */
const HORIZON_DEG = -0.833;

/** Hauteur du soleil au-dessus de l'horizon, en degrés (formules simplifiées, précises à environ 1 minute). */
export function sunAltitude(date: Date, { lat, lng }: LatLng): number {
  const d = (date.getTime() - J2000_MS) / DAY_MS;
  const anomaly = (357.529 + 0.98560028 * d) * RAD;
  const longitude = (280.459 + 0.98564736 * d + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.00000036 * d) * RAD;
  const rightAscension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const hourAngle = (280.46061837 + 360.98564736629 * d + lng) * RAD - rightAscension;
  const sinAltitude =
    Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(sinAltitude) / RAD;
}

/** Nuit : entre le coucher et le lever du soleil à cet endroit. Ne dépend pas du fuseau horaire du téléphone. */
export const isNight = (date: Date, at: LatLng) => sunAltitude(date, at) < HORIZON_DEG;
