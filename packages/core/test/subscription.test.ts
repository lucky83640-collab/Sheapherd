import { describe, expect, it } from "vitest";
import { isSubscribed, periodEnd } from "../src/subscription.js";

describe("abonnement", () => {
  it("reste valable jusqu'à la fin de la période après un arrêt", () => {
    const s = { provider: "test" as const, startedAt: "2026-12-10T12:00:00Z", endsAt: "2027-01-10T12:00:00Z" };
    expect(isSubscribed(null, new Date())).toBe(false);
    expect(isSubscribed({ ...s, endsAt: null }, new Date("2030-01-01"))).toBe(true);
    expect(isSubscribed(s, new Date("2027-01-10T11:59:59Z"))).toBe(true);
    expect(isSubscribed(s, new Date("2027-01-10T12:00:00Z"))).toBe(false);
  });

  it("termine la période au même jour du mois, sans déborder des mois courts", () => {
    const end = (start: string, now: string) => periodEnd(start, new Date(now)).toISOString().slice(0, 10);
    expect(end("2026-12-10T12:00:00Z", "2026-12-20T00:00:00Z")).toBe("2027-01-10");
    expect(end("2026-12-10T12:00:00Z", "2027-02-10T12:00:00Z")).toBe("2027-03-10");
    expect(end("2027-01-31T12:00:00Z", "2027-02-01T00:00:00Z")).toBe("2027-02-28");
    expect(end("2027-01-31T12:00:00Z", "2027-03-01T00:00:00Z")).toBe("2027-03-31");
  });
});
