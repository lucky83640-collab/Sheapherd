import { describe, expect, it } from "vitest";
import {
  evaluateClaim,
  hasUndeniableProof,
  rewardAmount,
  type Alert,
  type Proof,
  type RewardClaim,
  type RewardContext,
} from "../src/index.js";

const proof = (type: Proof["type"]): Proof => ({ type, reference: `ref-${type}`, verifiedBy: "m1", verifiedAt: "" });
const ctx: RewardContext = { activeSubscribers: 10_000, subscriptionPriceCents: 499, alreadyAwardedCents: 0, guardianPastRewards: 0 };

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

  const complete = { ...claim, complaintReference: "PV-1", offenderIdentified: true, victimConfirmed: true };

  it("attend une preuve incontestable même avec plainte et auteur retrouvé", () => {
    expect(evaluateClaim(complete, alert, ctx).status).toBe("en_attente_preuve");
    const onlyVideo = { ...complete, proofs: [proof("presence_gps"), proof("video_horodatee")] };
    expect(evaluateClaim(onlyVideo, alert, ctx).status).toBe("en_attente_preuve");
  });

  it("devient éligible avec une attestation officielle et la présence GPS", () => {
    const res = evaluateClaim({ ...complete, proofs: [proof("presence_gps"), proof("attestation_officielle")] }, alert, ctx);
    expect(res.status).toBe("eligible");
    // 10 000 × 4,99 € × 30 % = 14 970 € ; 0,5 % = 74,85 € ; partagé entre 2 Gardiens.
    expect(res.amountCents).toBe(3743);
  });

  it("refuse un Gardien qui n'a pas répondu", () => {
    expect(evaluateClaim({ ...claim, guardianId: "x" }, alert).status).toBe("refusee");
  });

  it("accepte vidéo + témoin indépendant à la place de l'attestation, jamais sans présence GPS", () => {
    expect(hasUndeniableProof([proof("presence_gps"), proof("video_horodatee"), proof("temoin_independant")])).toBe(true);
    expect(hasUndeniableProof([proof("attestation_officielle"), proof("video_horodatee")])).toBe(false);
  });
});

describe("rewardAmount", () => {
  const solo: Alert = { ...alert, responderIds: ["g1"] };

  it("est proportionnel au nombre d'abonnements", () => {
    expect(rewardAmount(solo, { ...ctx, activeSubscribers: 20_000 })).toBe(2 * rewardAmount(solo, ctx));
  });

  it("progresse avec les récompenses passées du Gardien", () => {
    const first = rewardAmount(solo, ctx);
    expect(rewardAmount(solo, { ...ctx, guardianPastRewards: 1 })).toBe(Math.round(first * 1.25));
    expect(rewardAmount(solo, { ...ctx, guardianPastRewards: 3 })).toBe(Math.round(first * 1.5));
    expect(rewardAmount(solo, { ...ctx, guardianPastRewards: 10 })).toBe(Math.round(first * 2));
  });

  it("ne dépasse jamais ce qui reste dans le fonds du mois", () => {
    expect(rewardAmount(solo, { ...ctx, alreadyAwardedCents: 1_497_000 - 1_000 })).toBe(1_000);
    expect(rewardAmount(solo, { ...ctx, activeSubscribers: 0 })).toBe(0);
  });
});
