import { describe, expect, it } from "vitest";
// L'app mobile n'a pas son propre lanceur de tests : ce calcul pur est vérifié ici.
import { isNight } from "../../../apps/mobile/src/sun.js";

const paris = { lat: 48.8566, lng: 2.3522 };
const reunion = { lat: -20.879, lng: 55.448 };
const martinique = { lat: 14.604, lng: -61.068 };

/** Première minute (UTC) du jour où l'état bascule vers `night`. */
function switchAt(day: string, at: typeof paris, night: boolean) {
  const start = Date.parse(`${day}T00:00:00Z`);
  for (let m = 1; m < 1440; m++) {
    if (isNight(new Date(start + m * 60_000), at) === night && isNight(new Date(start + (m - 1) * 60_000), at) !== night) return m;
  }
  return -1;
}

describe("jour ou nuit selon le soleil", () => {
  it("suit les équinoxes et les solstices à Paris", () => {
    // Durée du jour : environ 8 h 15 au solstice d'hiver, 16 h 10 au solstice d'été.
    const length = (day: string) => switchAt(day, paris, true) - switchAt(day, paris, false);
    expect(Math.abs(length("2026-12-21") - 495)).toBeLessThan(5);
    expect(Math.abs(length("2026-06-21") - 970)).toBeLessThan(5);
  });

  it("change avec le lieu au même instant, outre-mer compris", () => {
    const evening = new Date("2026-12-26T17:30:00Z"); // 18 h 30 à Paris, 21 h 30 à La Réunion, 13 h 30 en Martinique
    expect(isNight(evening, paris)).toBe(true);
    expect(isNight(evening, reunion)).toBe(true);
    expect(isNight(evening, martinique)).toBe(false);
  });

  it("n'est pas la nuit à 21 h en été à Paris", () => {
    expect(isNight(new Date("2026-06-21T19:00:00Z"), paris)).toBe(false);
  });
});
