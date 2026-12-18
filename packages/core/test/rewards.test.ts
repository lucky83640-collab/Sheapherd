import { describe, expect, it } from "vitest";
import { evaluateClaim, type Alert, type RewardClaim } from "../src/index.js";

const alert: Alert = { id: "a1", userId: "u1", createdAt: "", status: "resolue", responderIds: ["g1", "g2"] };
const claim: RewardClaim = { id: "c1", alertId: "a1", guardianId: "g1", status: "en_attente_plainte" };

describe("evaluateClaim", () => {
  it("attend la plainte", () => {
    expect(evaluateClaim(claim, alert).status).toBe("en_attente_plainte");
  });

  it("attend que l'auteur soit retrouvé", () => {
    expect(evaluateClaim({ ...claim, complaintReference: "PV-1", victimConfirmed: true }, alert).status).toBe(
      "en_attente_enquete",
    );
  });

  it("devient éligible avec plainte, auteur retrouvé et confirmation", () => {
    const res = evaluateClaim(
      { ...claim, complaintReference: "PV-1", offenderIdentified: true, victimConfirmed: true },
      alert,
    );
    expect(res.status).toBe("eligible");
    expect(res.amountCents).toBe(2500);
  });

  it("refuse un Gardien qui n'a pas répondu", () => {
    expect(evaluateClaim({ ...claim, guardianId: "x" }, alert).status).toBe("refusee");
  });
});
