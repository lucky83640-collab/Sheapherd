import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { Store } from "../src/store.js";
import { demoIncidents } from "./fixtures/demo.js";

describe("API", () => {
  const app = createApp();

  it("démarre sans aucun signalement fictif", async () => {
    const res = await request(app).get("/incidents");
    expect(res.body).toEqual([]);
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
    const identified = await request(app).post(`/claims/${claim.id}/offender-identified`);
    expect(identified.body.status).toBe("en_attente_preuve");
    const proof = (type: string) =>
      request(app).post(`/claims/${claim.id}/proofs`).send({ type, reference: `doc-${type}`, moderatorId: "m1" });
    expect((await proof("presence_gps")).body.status).toBe("en_attente_preuve");
    const done = await proof("attestation_officielle");
    expect(done.body.status).toBe("eligible");
    // 1 000 abonnés × 2 € × 30 % = 600 € de fonds ; 0,5 % → 3 €, relevé au minimum de 20 €.
    expect(done.body.amountCents).toBe(2000);
  });
});

describe("Vigilance", () => {
  const app = createApp();
  const vieuxPort = { south: 43.29, west: 5.36, north: 43.305, east: 5.39 };

  it("renvoie les cellules H3 du rectangle avec niveau et sources", async () => {
    const res = await request(app).get("/vigilance").query(vieuxPort);
    expect(res.status).toBe(200);
    expect(res.body.cells.length).toBeGreaterThan(10);
    expect(res.body.sources[0].label).toMatch(/SSMSI/);
    const cell = res.body.cells[0];
    expect(cell.h3).toMatch(/^89/);
    expect(cell.polygon.length).toBeGreaterThanOrEqual(5);
    expect(cell.label).toMatch(/Vigilance/);
    expect(cell.quartier).toBeTruthy();
    expect(cell.area).toMatch(/arrondissement/);
  });

  it("n'a pas de cellule en mer (contours officiels des quartiers)", async () => {
    // Large du Vieux-Port, entre la côte et le Frioul.
    const res = await request(app).get("/vigilance").query({ south: 43.285, west: 5.31, north: 43.295, east: 5.33 });
    expect(res.body.cells).toHaveLength(0);
  });

  it("prend en compte les signalements de 3 personnes distinctes", async () => {
    const withDemo = createApp(new Store(demoIncidents));
    const res = await request(withDemo).get("/vigilance").query(vieuxPort);
    const max = Math.max(...res.body.cells.map((c: { level: number }) => c.level));
    const withReports = res.body.cells.filter((c: { factors: { label: string }[] }) =>
      c.factors.some((f) => f.label.startsWith("Signalements")),
    );
    expect(withReports.length).toBe(1);
    expect(withReports[0].level).toBe(max);

    // Sans signalement (serveur réel), aucune cellule n'est modifiée.
    const real = await request(app).get("/vigilance").query(vieuxPort);
    expect(real.body.cells.flatMap((c: { factors: { label: string }[] }) => c.factors).some(
      (f: { label: string }) => f.label.startsWith("Signalements"),
    )).toBe(false);
  });

  it("tient compte de l'éclairage public la nuit seulement", async () => {
    const labels = async (night: boolean) =>
      (await request(app).get("/vigilance").query({ ...vieuxPort, night })).body.cells.flatMap(
        (c: { factors: { label: string }[] }) => c.factors.map((f) => f.label),
      );
    expect(await labels(false)).not.toContain("Rue bien éclairée la nuit");
    expect(await labels(true)).toContain("Rue bien éclairée la nuit");
  });

  it("refuse un rectangle invalide", async () => {
    const res = await request(app).get("/vigilance").query({ south: 44, north: 43, west: 5, east: 6 });
    expect(res.status).toBe(400);
  });
});

describe("Itinéraires (rues OpenStreetMap)", () => {
  const app = createApp();
  const vieuxPort = "43.2951,5.3742";
  const castellane = "43.2865,5.3833";

  it("propose des itinéraires sur le vrai réseau, le recommandé au moins aussi sûr que le plus rapide", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: castellane, night: "true" });
    expect(res.status).toBe(200);
    expect(res.body.attribution).toMatch(/OpenStreetMap/);
    const routes = res.body.routes;
    expect(routes.length).toBeGreaterThanOrEqual(1);
    const fastest = routes[0];
    const safest = routes.at(-1);
    expect(fastest.lengthMeters).toBeGreaterThan(1000);
    expect(fastest.lengthMeters).toBeLessThan(2500);
    expect(safest.safetyScore).toBeGreaterThanOrEqual(fastest.safetyScore);
    expect(safest.lengthMeters).toBeLessThan(fastest.lengthMeters * 1.3);
    expect(safest.profiles).toContain("recommande");
    expect(fastest.positions.length).toBeGreaterThan(10);
    const texts = safest.steps.map((s: { instruction: string }) => s.instruction);
    expect(texts.some((t: string) => /^Tourne à (droite|gauche) (rue|cours|place|boulevard|avenue) /.test(t))).toBe(true);
    expect(texts.at(-1)).toBe("Tu arrives à destination");
  });

  it("refuse un point en mer", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: "43.27,5.30" });
    expect(res.status).toBe(422);
  });

  it("refuse des coordonnées mal formées", async () => {
    const res = await request(app).get("/itineraires").query({ from: "abc", to: castellane });
    expect(res.status).toBe(400);
  });
});
