import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("API", () => {
  const app = createApp();

  it("liste les zones avec un niveau de danger", async () => {
    const res = await request(app).get("/zones");
    expect(res.status).toBe(200);
    const noailles = res.body.find((z: { id: string }) => z.id === "z-noailles");
    expect(noailles.dangerLevel).toBeGreaterThan(0);
  });

  it("calcule un itinéraire qui évite les rues désertes", async () => {
    const res = await request(app).get("/route").query({ from: "n1", to: "n4", night: "true" });
    expect(res.status).toBe(200);
    expect(res.body.segmentIds).toEqual(["s1", "s2", "s3"]);
  });

  it("refuse un signalement invalide", async () => {
    const res = await request(app).post("/incidents").send({ category: "vol" });
    expect(res.status).toBe(400);
  });

  it("déroule une alerte jusqu'à une récompense éligible", async () => {
    const alert = (await request(app).post("/alerts").send({ userId: "u1" })).body;
    await request(app).post(`/alerts/${alert.id}/respond`).send({ guardianId: "g1" });
    await request(app).post(`/alerts/${alert.id}/resolve`);
    const claim = (
      await request(app)
        .post(`/alerts/${alert.id}/claims`)
        .send({ guardianId: "g1", complaintReference: "PV-123", victimConfirmed: true })
    ).body;
    expect(claim.status).toBe("en_attente_enquete");
    const done = await request(app).post(`/claims/${claim.id}/offender-identified`);
    expect(done.body.status).toBe("eligible");
    expect(done.body.amountCents).toBe(5000);
  });
});
