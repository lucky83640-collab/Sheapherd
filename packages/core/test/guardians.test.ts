import { describe, expect, it } from "vitest";
import { FUZZY_RADIUS_METERS, alertPermission, distanceMeters, fuzzyCenter, isWithinHours, isWithinReach, nearestCandidate, parisMonth, reachMeters } from "../src/index.js";

const now = new Date("2026-12-26T12:00:00Z");
const alert = (createdAt: string, complaintFiled: boolean, counted = true) => ({ createdAt, complaintFiled, counted });

describe("droit à une alerte", () => {
  it("autorise la première alerte", () => {
    expect(alertPermission([], now, true)).toEqual({ allowed: true });
  });
  it("demande un abonnement avant tout", () => {
    expect(alertPermission([], now, false)).toEqual({ allowed: false, reason: "abonnement_requis" });
  });
  it("demande une plainte avant une nouvelle alerte, même le mois suivant", () => {
    expect(alertPermission([alert("2026-11-02T10:00:00Z", false)], now, true)).toEqual({ allowed: false, reason: "plainte_requise" });
  });
  it("limite à une alerte par mois, plainte déposée ou non", () => {
    expect(alertPermission([alert("2026-12-02T10:00:00Z", true)], now, true)).toEqual({ allowed: false, reason: "limite_mensuelle" });
  });
  it("ne cumule pas les mois sans alerte", () => {
    const past = [alert("2026-08-02T10:00:00Z", true), alert("2026-12-01T10:00:00Z", true)];
    expect(alertPermission(past, now, true).allowed).toBe(false);
  });
  it("ne compte pas une alerte sans Gardien retenu", () => {
    expect(alertPermission([alert("2026-12-02T10:00:00Z", false, false)], now, true)).toEqual({ allowed: true });
  });
  it("compte les mois à l'heure de Paris", () => {
    expect(parisMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01");
  });
});

describe("position et disponibilité", () => {
  it("étend l'alerte par étapes quand personne ne répond", () => {
    expect([0, 29_999, 30_000, 600_000].map(reachMeters)).toEqual([200, 200, 300, 300]);
  });
  it("tient compte de l'erreur du GPS, sans jamais dépasser 50 m de marge", () => {
    expect(isWithinReach(320, 300, 5, 5)).toBe(false);
    expect(isWithinReach(320, 300, 30, 10)).toBe(true);
    expect(isWithinReach(345, 300, null, 5)).toBe(true);
    expect(isWithinReach(360, 300, 500, 500)).toBe(false);
  });
  it("la zone approximative contient toujours la vraie position", () => {
    const p = { lat: 43.2945, lng: 5.3845 };
    for (let i = 0; i < 500; i++) expect(distanceMeters(p, fuzzyCenter(p))).toBeLessThan(FUZZY_RADIUS_METERS);
  });
  it("gère une plage horaire qui passe minuit", () => {
    const hours = { start: 18, end: 2 };
    expect([17, 18, 23, 0, 1, 2].map((h) => isWithinHours(h, hours))).toEqual([false, true, true, true, true, false]);
    expect(isWithinHours(5, { start: 0, end: 0 })).toBe(true);
  });
  it("retient le Gardien le plus proche", () => {
    const at = (id: string, lat: number) => ({ id, position: { lat, lng: 5.38 } });
    expect(nearestCandidate([at("loin", 43.3), at("pres", 43.291)], { lat: 43.29, lng: 5.38 })?.id).toBe("pres");
    expect(nearestCandidate([], { lat: 43.29, lng: 5.38 })).toBeUndefined();
  });
});
