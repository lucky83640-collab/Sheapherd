import { describe, expect, it } from "vitest";
import { ageOn } from "../src/age.js";

describe("âge", () => {
  const at = (iso: string) => new Date(iso);
  it("change le jour de l'anniversaire, à l'heure de Paris", () => {
    expect(ageOn("2008-12-28", at("2026-12-27T22:59:00Z"))).toBe(17);
    expect(ageOn("2008-12-28", at("2026-12-27T23:00:00Z"))).toBe(18); // minuit à Paris
  });
  it("gère le 29 février", () => {
    expect(ageOn("2008-02-29", at("2026-02-28T12:00:00Z"))).toBe(17);
    expect(ageOn("2008-02-29", at("2026-03-01T12:00:00Z"))).toBe(18);
  });
  it("refuse une date impossible, future ou invraisemblable", () => {
    for (const d of ["2007-02-30", "2007-13-01", "27/12/2000", "2030-01-01", "1800-01-01", ""]) expect(ageOn(d, at("2026-12-27T12:00:00Z"))).toBeNull();
  });
});
