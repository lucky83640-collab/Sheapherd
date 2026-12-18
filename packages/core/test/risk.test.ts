import { describe, expect, it } from "vitest";
import { incidentWeight, pointInPolygon, scoreToLevel, scoreZone, type Incident } from "../src/index.js";

const square = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 1 },
  { lat: 1, lng: 1 },
  { lat: 1, lng: 0 },
];
const now = new Date("2026-12-18T00:00:00Z");
const incident = (over: Partial<Incident> = {}): Incident => ({
  id: "i",
  position: { lat: 0.5, lng: 0.5 },
  category: "vol",
  severity: 3,
  reportedAt: now.toISOString(),
  verified: true,
  ...over,
});

describe("risk", () => {
  it("détecte un point dans un polygone", () => {
    expect(pointInPolygon({ lat: 0.5, lng: 0.5 }, square)).toBe(true);
    expect(pointInPolygon({ lat: 2, lng: 2 }, square)).toBe(false);
  });

  it("un incident ancien ou non vérifié pèse moins", () => {
    const fresh = incidentWeight(incident(), now);
    expect(incidentWeight(incident({ reportedAt: "2026-09-19T00:00:00Z" }), now)).toBeCloseTo(fresh / 2, 1);
    expect(incidentWeight(incident({ verified: false }), now)).toBe(fresh / 2);
  });

  it("une zone sans incident est sûre, une zone chargée est dangereuse", () => {
    const base = { id: "z", name: "Test", polygon: square };
    expect(scoreZone(base, [], now).dangerLevel).toBe(0);
    const many = Array.from({ length: 10 }, (_, k) => incident({ id: String(k), category: "agression", severity: 4 }));
    const zone = scoreZone(base, many, now);
    expect(zone.dangerLevel).toBe(4);
    expect(zone.incidentCount).toBe(10);
  });

  it("convertit les scores en niveaux", () => {
    expect([0, 10, 30, 55, 80].map(scoreToLevel)).toEqual([0, 1, 2, 3, 4]);
  });
});
