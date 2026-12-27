import { describe, expect, it } from "vitest";
import {
  averagePlaceEffect,
  cellVigilance,
  lightingEffect,
  placeEffect,
  priorEffect,
  reportsEffect,
  type CellInput,
  type Incident,
  type Place,
} from "../src/index.js";

const now = new Date("2026-12-01T00:00:00Z");
const inc = (reporterId: string, severity: Incident["severity"] = 4): Incident => ({
  id: `${reporterId}-${severity}`,
  reporterId,
  position: { lat: 43.3, lng: 5.38 },
  category: "agression",
  severity,
  reportedAt: "2026-11-25T00:00:00Z",
  verified: true,
});
const area = (rate: number | null) => ({ code: "a", name: "A", rate });
const quiet: Place = { establishments: 40, shops: 2, bars: 0, stops: 2, station: false };
const center: Place = { establishments: 400, shops: 90, bars: 8, stops: 9, station: false };
const cell = (over: Partial<CellInput> = {}): CellInput => ({
  prior: area(1), place: quiet, lamps: null, lightsOff: null, incidents: [], ...over,
});
const ctx = { averagePlace: 1, expectedReportsPerCell: 0.1 };

describe("vigilance", () => {
  it("plafonne l'influence des chiffres officiels", () => {
    expect(priorEffect(area(100))).toBe(1.6);
    expect(priorEffect(area(0.1))).toBe(0.7);
    expect(priorEffect(area(1))).toBe(1);
  });

  it("distingue le centre animé des secteurs calmes d'une même commune", () => {
    const c = { ...ctx, averagePlace: averagePlaceEffect([quiet, center]) };
    const a = cellVigilance(cell({ place: quiet }), c, false, now);
    const b = cellVigilance(cell({ place: center }), c, false, now);
    expect(b.level!).toBeGreaterThan(a.level!);
  });

  it("garde le chiffre officiel comme moyenne de la commune", () => {
    const places = [quiet, quiet, center];
    const c = { ...ctx, averagePlace: averagePlaceEffect(places) };
    const total = places.reduce((s, p) => s + p.establishments, 0);
    const mean = places.reduce((s, p) => s + cellVigilance(cell({ place: p }), c, false, now).value! * p.establishments, 0) / total;
    expect(mean).toBeCloseTo(1, 1);
  });

  it("compte les bars la nuit seulement", () => {
    const labels = (night: boolean) => placeEffect(center, night).factors.map((f) => f.label);
    expect(labels(false)).not.toContain("Plusieurs bars ouverts le soir");
    expect(labels(true)).toContain("Plusieurs bars ouverts le soir");
  });

  it("n'utilise l'éclairage que la nuit, et l'inventaire avant le satellite", () => {
    expect(lightingEffect(0, true, false)).toBe(1);
    expect(lightingEffect(0, null, true)).toBeGreaterThan(1);
    expect(lightingEffect(null, true, true)).toBeGreaterThan(1);
    expect(lightingEffect(null, null, true)).toBe(1);
    expect(lightingEffect(50, true, true)).toBeLessThan(1);
  });

  it("ne descend jamais la nuit sous le niveau du jour, même bien éclairé", () => {
    for (const place of [quiet, center]) {
      for (const lamps of [null, 0, 20, 60]) {
        const day = cellVigilance(cell({ place, lamps }), ctx, false, now);
        const night = cellVigilance(cell({ place, lamps }), ctx, true, now);
        expect(night.value!).toBeGreaterThanOrEqual(day.value!);
      }
    }
  });

  it("n'invente pas de niveau sans chiffres publiés, sauf avec assez de signalements", () => {
    const none = cellVigilance(cell({ prior: area(null) }), ctx, false, now);
    expect(none.level).toBeNull();
    expect(none.label).toBe("Pas de données");
    const reported = cellVigilance(cell({ prior: area(null), incidents: [inc("u1"), inc("u2"), inc("u3")] }), ctx, false, now);
    expect(reported.level).not.toBeNull();
  });

  it("ignore les signalements tant qu'il n'y a pas 3 personnes distinctes", () => {
    const sameUser = [inc("u1"), inc("u1", 5), inc("u1", 3), inc("u2")];
    expect(reportsEffect(sameUser, 0.1, now)).toBe(1);
    const three = [inc("u1"), inc("u2"), inc("u3")];
    expect(reportsEffect(three, 0.1, now)).toBeGreaterThan(1);
  });
});
