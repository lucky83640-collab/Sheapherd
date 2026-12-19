import { describe, expect, it } from "vitest";
import { cellVigilance, lightingEffect, priorEffect, reportsEffect, type Incident } from "../src/index.js";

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

describe("vigilance", () => {
  it("plafonne l'influence du prior d'arrondissement", () => {
    expect(priorEffect({ code: "a", name: "A", rate: 100 }, 5)).toBe(1.4);
    expect(priorEffect({ code: "a", name: "A", rate: 0.1 }, 5)).toBe(0.7);
  });

  it("n'utilise l'éclairage que la nuit", () => {
    expect(lightingEffect(0, false)).toBe(1);
    expect(lightingEffect(0, true)).toBeGreaterThan(1);
    expect(lightingEffect(null, true)).toBe(1);
  });

  it("ignore les signalements tant qu'il n'y a pas 3 personnes distinctes", () => {
    const sameUser = [inc("u1"), inc("u1", 5), inc("u1", 3), inc("u2")];
    expect(reportsEffect(sameUser, 0.1, now)).toBe(1);
    const three = [inc("u1"), inc("u2"), inc("u3")];
    expect(reportsEffect(three, 0.1, now)).toBeGreaterThan(1);
  });

  it("monte d'un niveau la nuit dans une rue sombre", () => {
    const cell = { prior: { code: "a", name: "A", rate: 5 }, lamps: 0, incidents: [] };
    const ctx = { referenceRate: 5, expectedReportsPerCell: 0.1 };
    const day = cellVigilance(cell, ctx, false, now);
    const night = cellVigilance(cell, ctx, true, now);
    expect(night.level).toBeGreaterThan(day.level);
    expect(night.factors.map((f) => f.label)).toContain("Peu d'éclairage la nuit");
  });
});
