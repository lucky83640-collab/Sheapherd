import { pointInPolygon } from "@sheapherd/core";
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
    expect(cell.area).toMatch(/Marseille .* arrondissement/);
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

  const around = (lat: number, lng: number, size = 0.02) => ({
    south: lat - size / 2, north: lat + size / 2, west: lng - size / 2, east: lng + size / 2,
  });
  type Cell = { h3: string; level: number | null; value: number | null; label: string; area: string | null };
  const cellsAt = async (lat: number, lng: number, night = false, size = 0.02) =>
    (await request(app).get("/vigilance").query({ ...around(lat, lng, size), night })).body.cells as Cell[];

  it.each([
    ["Paris", 48.8584, 2.347, /Paris .* arrondissement/],
    ["Lyon", 45.7605, 4.8597, /Lyon .* arrondissement/],
    ["Toulouse", 43.6045, 1.444, /Toulouse/],
    ["Aurillac", 44.9275, 2.44, /Aurillac/],
    ["Ajaccio", 41.927, 8.734, /Ajaccio/],
    ["Saint-Denis (La Réunion)", -20.879, 55.448, /Saint-Denis/],
  ])("couvre %s", async (_name, lat, lng, area) => {
    const cells = await cellsAt(lat, lng);
    expect(cells.length).toBeGreaterThan(5);
    expect(cells.some((c) => area.test(c.area ?? "") && c.level !== null)).toBe(true);
  });

  it("distingue les lieux à l'intérieur d'une même commune", async () => {
    const levels = new Set((await cellsAt(43.6045, 1.444, false, 0.05)).filter((c) => c.area === "Toulouse").map((c) => c.level));
    expect(levels.size).toBeGreaterThan(1);
  });

  it("ne rend jamais la nuit plus sûre que le jour au même endroit", async () => {
    for (const [lat, lng] of [[43.2859, 5.3838], [48.8584, 2.347], [45.899, 6.129]]) {
      const day = new Map((await cellsAt(lat, lng, false, 0.05)).map((c) => [c.h3, c.value]));
      for (const c of await cellsAt(lat, lng, true, 0.05)) {
        if (c.value !== null) expect(c.value).toBeGreaterThanOrEqual(day.get(c.h3)!);
      }
    }
  });

  it("affiche « Pas de données » quand les chiffres d'une commune ne sont pas publiés", async () => {
    // Aureille (13006) : moins de 2 indicateurs publiés sur 3.
    const cells = (await cellsAt(43.708, 4.941)).filter((c) => c.area === "Aureille");
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.every((c) => c.level === null && c.label === "Pas de données")).toBe(true);
  });

  it("n'a pas de zone hors de France", async () => {
    expect(await cellsAt(46.2044, 6.1432)).toHaveLength(0);
  });

  it.each([
    ["Londres", 51.5136, -0.1365, "Westminster"],
    ["Cardiff", 51.4816, -3.1791, "Cardiff"],
    ["Belfast", 54.597, -5.93, "Irlande du Nord"],
  ])("couvre le Royaume-Uni : %s", async (_name, lat, lng, area) => {
    const res = await request(app).get("/vigilance").query(around(lat, lng));
    const cells = res.body.cells as Cell[];
    expect(cells.length).toBeGreaterThan(5);
    expect(cells.some((c) => c.area === area && c.level !== null)).toBe(true);
    // Les sources affichées sont celles du pays regardé.
    const labels = res.body.sources.map((s: { label: string }) => s.label).join();
    expect(labels).toMatch(/data\.police\.uk/);
    expect(labels).not.toMatch(/SSMSI/);
  });

  it.each([
    ["Amsterdam", 52.3731, 4.8926, "Amsterdam", /CBS/],
    ["New York", 40.758, -73.9855, "Manhattan", /NYPD/],
    ["Chicago", 41.8837, -87.6289, "Chicago", /Chicago Police/],
    ["Toronto", 43.6561, -79.3802, null, /Open Government Licence – Ontario/],
    ["Barcelone", 41.3825, 2.1769, "Barcelona", /Portal Estadístico de Criminalidad/],
    ["Las Palmas", 28.1235, -15.4363, "Las Palmas de Gran Canaria", /Instituto Nacional de Estadística/],
    ["Oslo", 59.9127, 10.7461, "Oslo", /Statistisk sentralbyrå/],
    ["Helsinki", 60.1699, 24.9384, "Helsinki", /Tilastokeskus/],
    ["Dublin", 53.3478, -6.2597, "Dublin", /Central Statistics Office/],
  ])("couvre %s", async (_name, lat, lng, area, source) => {
    const res = await request(app).get("/vigilance").query(around(lat, lng));
    const cells = res.body.cells as Cell[];
    expect(cells.some((c) => c.level !== null && (area === null || c.area === area))).toBe(true);
    expect(res.body.sources.map((s: { label: string }) => s.label).join()).toMatch(source);
  });

  it("couvre la Colombie par municipalité, avec ses propres sources", async () => {
    const res = await request(app).get("/vigilance").query(around(4.6, -74.075, 0.03));
    const cells = res.body.cells as Cell[];
    expect(cells.some((c) => c.area === "Bogotá, D. C." && c.level !== null)).toBe(true);
    const labels = res.body.sources.map((s: { label: string }) => s.label).join();
    expect(labels).toMatch(/Colombie : niveaux comparés à la moyenne de ce pays/);
    expect(labels).not.toMatch(/SSMSI|police\.uk/);
  });

  it.each([
    ["Édimbourg", 55.9533, -3.1883],
    ["Manchester", 53.4794, -2.2453],
  ])("laisse %s sans niveau : la police n'y publie pas ses chiffres", async (_name, lat, lng) => {
    const cells = await cellsAt(lat, lng);
    expect(cells.length).toBeGreaterThan(5);
    expect(cells.every((c) => c.level === null && c.label === "Pas de données")).toBe(true);
  });

  it("au Royaume-Uni, la nuit n'est jamais plus basse que le jour", async () => {
    const day = new Map((await cellsAt(51.51, -0.13, false, 0.05)).map((c) => [c.h3, c.value]));
    for (const c of await cellsAt(51.51, -0.13, true, 0.05)) {
      if (c.value !== null) expect(c.value).toBeGreaterThanOrEqual(day.get(c.h3)!);
    }
  });

  it.each([
    [0.03, "cellule"],
    [0.15, "secteur"],
    [0.7, "commune"],
    [2.5, "intercommunalite"],
    [6, "departement"],
  ])("adapte aussi le découpage en Angleterre (%s° : %s)", async (size, kind) => {
    const body = (await request(app).get("/vigilance").query(around(53.2, -2.2, size))).body;
    expect(body.kind).toBe(kind);
    expect(body.truncated).toBe(false);
    expect(body.cells.length).toBeGreaterThan(30);
    expect(body.cells.length).toBeLessThan(900);
    if (kind !== "cellule" && kind !== "secteur") expect(body.legend).toMatch(/zone de/);
  });

  it("signale Londres une seule fois, pas chacun de ses districts", async () => {
    const res = await request(app).get("/vigilance").query({ ...around(53.2, -2.2, 6), night: true });
    const names = res.body.hotSpots.map((h: { name: string }) => h.name);
    expect(names).toEqual(expect.arrayContaining(["Londres", "Birmingham"]));
    expect(names).not.toContain("Westminster");
  });

  it("montre la France et l'Angleterre ensemble de part et d'autre de la Manche", async () => {
    const res = await request(app).get("/vigilance").query(around(51.05, 1.5, 0.9));
    const labels = res.body.sources.map((s: { label: string }) => s.label).join();
    expect(labels).toMatch(/SSMSI/);
    expect(labels).toMatch(/data\.police\.uk/);
    expect(res.body.cells.map((c: Cell) => c.area)).toEqual(expect.arrayContaining(["Calais", "Dover"]));
  });

  it.each([
    [0.03, "cellule"],
    [0.15, "secteur"],
    [0.7, "commune"],
    [2.5, "intercommunalite"],
    [12, "departement"],
  ])("adapte le découpage au zoom, sans zone vide (%s° : %s)", async (size, kind) => {
    const body = (await request(app).get("/vigilance").query(around(46.5, 2.5, size))).body;
    expect(body.kind).toBe(kind);
    expect(body.truncated).toBe(false);
    expect(body.cells.length).toBeGreaterThan(30);
    expect(body.cells.length).toBeLessThan(900);
    // Tout point de l'écran est dans une zone.
    for (const dy of [-0.4, -0.1, 0.1, 0.4]) {
      for (const dx of [-0.25, 0, 0.25]) {
        const p = { lat: 46.5 + dy * Math.min(size, 5), lng: 2.5 + dx * Math.min(size, 5) };
        expect(body.cells.some((c: { polygon: typeof p[] }) => pointInPolygon(p, c.polygon)), `${kind} ${p.lat},${p.lng}`).toBe(true);
      }
    }
  });

  it("montre les arrondissements à la place de Paris, Lyon et Marseille entières", async () => {
    const areas = (await cellsAt(48.86, 2.35, true, 0.6)).map((c) => c.area);
    expect(areas).toContain("Paris 18e arrondissement");
    expect(areas).not.toContain("Paris");
  });

  it("signale les villes qui ont des zones élevées, que la moyenne cacherait", async () => {
    const body = (await request(app).get("/vigilance").query({ ...around(46.5, 2.5, 12), night: true })).body;
    expect(body.hotSpots.map((h: { name: string }) => h.name)).toContain("Paris");
    expect(body.hotSpots.length).toBeLessThanOrEqual(12);
    const near = (await request(app).get("/vigilance").query(vieuxPort)).body;
    expect(near.hotSpots).toEqual([]);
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

  it("annonce l'éclairage connu et inconnu sans les confondre", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: castellane, night: "true" });
    for (const r of res.body.routes) {
      expect(r.litShare + r.litUnknownShare).toBeLessThanOrEqual(1.01);
      expect(r.litUnknownShare).toBeGreaterThanOrEqual(0);
    }
  });

  it("donne la position des lampadaires et des caméras le long du trajet", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: castellane, night: "true" });
    for (const r of res.body.routes) {
      expect(r.lampPositions.length).toBeGreaterThan(40);
      expect(r.cameraPositions).toHaveLength(r.cameras);
      expect(r.lampPositions[0].lat).toBeCloseTo(43.29, 1);
    }
  });

  it("refuse de faire marcher plus de 20 km", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: "43.5297,5.4474" });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/20 km/);
  });

  it("dit ce qui est couvert quand le départ est hors du réseau", async () => {
    const res = await request(app).get("/itineraires").query({ from: "43.20,5.30", to: "43.21,5.31" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("depart_hors_zone");
    expect(res.body.error).toMatch(/Les trajets couvrent /);
  });

  it("refuse un point en mer", async () => {
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: "43.25,5.33" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("arrivee_hors_zone");
  });

  it("ne fait pas marcher jusqu'à une île", async () => {
    // Îles du Frioul : des rues, mais aucun chemin à pied depuis le Vieux-Port.
    const res = await request(app).get("/itineraires").query({ from: vieuxPort, to: "43.2795,5.3045" });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/île/);
  });

  it("refuse des coordonnées mal formées", async () => {
    const res = await request(app).get("/itineraires").query({ from: "abc", to: castellane });
    expect(res.status).toBe(400);
  });
});
