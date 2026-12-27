import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { distanceMeters } from "@sheapherd/core";
import { createApp } from "../src/app.js";
import { GuardianService } from "../src/guardians/service.js";
import { Store } from "../src/store.js";

const VICTIM = { lat: 43.2945, lng: 5.3845 };
const north = (m: number) => ({ lat: VICTIM.lat + m / 111_320, lng: VICTIM.lng });

/** Partagé : charger le réseau de rues est lent, et l'entraide ne s'en sert pas. */
const store = new Store();
let time: number;
let service: GuardianService;
let app: ReturnType<typeof createApp>;
const wait = (ms: number) => (time += ms);

const as = (token: string) => {
  const send = (method: "get" | "post" | "put" | "delete") => (path: string, body?: object) =>
    request(app)[method](`/entraide${path}`).set("Authorization", `Bearer ${token}`).send(body);
  return { get: send("get"), post: send("post"), put: send("put"), del: send("delete") };
};
const mod = () => as("secret-mod");

async function newPerson() {
  return as((await request(app).post("/entraide/personnes").send({ firstName: "Inès" })).body.token);
}

async function newGuardian(firstName = "Karim") {
  const { id, token } = (await request(app).post("/entraide/gardiens").send({ firstName })).body;
  const g = as(token);
  await g.post("/moi/identite");
  await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true });
  await g.post("/moi/formation", { answers: { q1: 1, q2: 0, q3: 2 } });
  await g.post("/moi/charte", { version: "2026-12" });
  await g.put("/moi/disponibilite", { available: true });
  return { ...g, id, at: async (m: number) => (await g.post("/moi/signal", { position: north(m) })).body };
}

/** Alerte prise en charge par un Gardien à 300 m. */
async function retained() {
  const p = await newPerson();
  const g = await newGuardian();
  const alert = (await p.post("/alertes", { position: VICTIM })).body;
  await g.at(300);
  await g.post(`/moi/alertes/${alert.id}/accepter`);
  wait(10_000);
  expect((await g.at(300)).alert.phase).toBe("retenu");
  return { p, g, id: alert.id as string };
}

beforeEach(() => {
  time = Date.parse("2026-12-10T12:00:00Z");
  service = new GuardianService({ demo: false, testAlerts: true, activeSubscribers: () => 1_000, now: () => new Date(time) });
  app = createApp(store, { guardians: service, moderationToken: "secret-mod" });
});

describe("inscription du Gardien", () => {
  it("n'ouvre la disponibilité qu'après toutes les étapes, avec une identité validée par la modération", async () => {
    const { id, token } = (await request(app).post("/entraide/gardiens").send({ firstName: "Karim" })).body;
    const g = as(token);
    expect((await g.post("/moi/identite")).body.identity).toBe("en_attente");
    expect((await g.post("/moi/formation", { answers: { q1: 0, q2: 0, q3: 2 } })).status).toBe(422);
    await g.post("/moi/formation", { answers: { q1: 1, q2: 0, q3: 2 } });
    await g.post("/moi/charte", { version: "2026-12" });
    expect((await g.put("/moi/disponibilite", { available: true })).status).toBe(403);
    await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true });
    expect((await g.put("/moi/disponibilite", { available: true })).body.available).toBe(true);
  });

  it("refuse les accès sans jeton, avec le mauvais type de jeton, ou à la modération", async () => {
    const p = await newPerson();
    const g = await newGuardian();
    expect((await request(app).get("/entraide/moi")).status).toBe(401);
    expect((await p.get("/moi")).status).toBe(401);
    expect((await g.post("/alertes", { position: VICTIM })).status).toBe(401);
    expect((await g.get("/moderation")).status).toBe(403);
    app = createApp(store, { guardians: service });
    expect((await mod().get("/moderation")).status).toBe(403);
    expect((await g.post("/demo/alerte")).status).toBe(404);
  });
});

describe("alerte", () => {
  it("ne montre qu'une zone approximative tant que le Gardien n'est pas retenu", async () => {
    const p = await newPerson();
    const [near, far] = [await newGuardian("Près"), await newGuardian("Loin")];
    const alert = (await p.post("/alertes", { position: VICTIM })).body;
    const seen = await far.at(500);
    await near.at(200);
    expect(seen.alert.phase).toBe("proposee");
    expect(seen.alert.zone.center).not.toEqual(VICTIM);
    expect(distanceMeters(seen.alert.zone.center, VICTIM)).toBeLessThan(150);
    expect(JSON.stringify(seen)).not.toMatch(/43\.2945[,}]/); // la valeur exacte, pas un tirage qui commence pareil
    expect(JSON.stringify(seen)).not.toContain("Inès");

    // Le plus loin répond en premier, mais c'est le plus proche qui est retenu.
    await far.post(`/moi/alertes/${alert.id}/accepter`);
    wait(4_000);
    expect((await near.post(`/moi/alertes/${alert.id}/accepter`)).body.alert.phase).toBe("attente");
    wait(6_000);
    const chosen = (await near.at(200)).alert;
    expect(chosen).toMatchObject({ phase: "retenu", position: VICTIM, firstName: "Inès" });
    expect((await far.at(500)).alert).toBeNull();
    expect((await far.post(`/moi/alertes/${alert.id}/messages`, { text: "?" })).status).toBe(404);
    const view = (await p.get(`/alertes/${alert.id}`)).body;
    expect(view.guardian.firstName).toBe("Près");
    expect(view.codeWord).toBe(chosen.codeWord);
  });

  it("n'alerte pas un Gardien trop loin, indisponible ou hors horaires", async () => {
    const p = await newPerson();
    const g = await newGuardian();
    await p.post("/alertes", { position: VICTIM });
    expect((await g.at(1200)).alert).toBeNull();
    expect((await g.at(300)).alert).not.toBeNull();
    await g.put("/moi/disponibilite", { hours: { start: 18, end: 23 } }); // il est 13 h à Paris
    expect((await g.at(300)).alert).toBeNull();
    await g.put("/moi/disponibilite", { hours: { start: 0, end: 0 }, available: false });
    expect((await g.at(300)).alert).toBeNull();
    expect(service.guardians.get(g.id)!.position).toBeNull();
  });

  it("repropose l'alerte si le Gardien renonce ou ne répond plus", async () => {
    const { p, g, id } = await retained();
    const other = await newGuardian("Autre");
    await g.post(`/moi/alertes/${id}/abandonner`);
    expect((await g.at(300)).alert).toBeNull();
    expect((await other.at(400)).alert.phase).toBe("proposee");
    await other.post(`/moi/alertes/${id}/accepter`);
    wait(10_000);
    expect((await other.at(400)).alert.phase).toBe("retenu");
    wait(5 * 60_000 + 1);
    expect((await p.get(`/alertes/${id}`)).body).toMatchObject({ status: "ouverte", guardian: null, codeWord: null });
  });

  it("efface la position exacte et les messages à la fin", async () => {
    const { p, g, id } = await retained();
    await g.post(`/moi/alertes/${id}/messages`, { text: "J'arrive" });
    expect((await p.get(`/alertes/${id}`)).body.messages).toHaveLength(1);
    expect((await g.post(`/moi/alertes/${id}/terminer`)).status).toBe(409); // pas encore sur place
    expect((await g.at(20)).alert.phase).toBe("sur_place");
    await g.post(`/moi/alertes/${id}/terminer`);
    expect(service.alerts[0]).toMatchObject({ status: "resolue", position: null, messages: [] });
    expect((await p.get(`/alertes/${id}`)).body.guardian).toBeNull();
  });
});

describe("ouverture des alertes", () => {
  it("refuse toute alerte tant que les essais ne sont pas ouverts", async () => {
    service = new GuardianService({ demo: false, activeSubscribers: () => 0 });
    app = createApp(store, { guardians: service });
    const p = await newPerson();
    expect((await request(app).get("/entraide/statut")).body).toEqual({ alerts: "ferme" });
    expect((await p.post("/alertes", { position: VICTIM })).status).toBe(403);
    expect(service.alerts).toHaveLength(0);
  });

  it("retrouve la dernière alerte et dit ce qui reste à faire", async () => {
    const { p, g, id } = await retained();
    expect((await p.get("/alertes/derniere")).body.alert).toMatchObject({ id, helped: null, complaintRequired: false });
    await g.at(10);
    await g.post(`/moi/alertes/${id}/terminer`);
    expect((await p.get("/alertes/derniere")).body.alert).toMatchObject({ status: "resolue", helped: { confirmed: null }, complaintRequired: true });
    await p.post(`/alertes/${id}/confirmer`, { helped: true });
    await p.post(`/alertes/${id}/plainte`, { reference: "PV-123" });
    expect((await p.get("/alertes/derniere")).body.alert).toMatchObject({ helped: { confirmed: true }, complaintRequired: false });
  });
});

describe("limite d'alertes", () => {
  it("demande une plainte, puis attend le mois suivant", async () => {
    const { p, g, id } = await retained();
    await g.at(10);
    await g.post(`/moi/alertes/${id}/terminer`);
    expect((await p.post("/alertes", { position: VICTIM })).body.reason).toBe("plainte_requise");
    await p.post(`/alertes/${id}/plainte`, { reference: "PV-123" });
    expect((await p.post("/alertes", { position: VICTIM })).body.reason).toBe("limite_mensuelle");
    time = Date.parse("2027-01-02T12:00:00Z");
    expect((await p.post("/alertes", { position: VICTIM })).status).toBe(201);
  });

  it("ne compte pas une alerte restée sans Gardien", async () => {
    const p = await newPerson();
    const { id } = (await p.post("/alertes", { position: VICTIM })).body;
    wait(15 * 60_000 + 1);
    expect((await p.get(`/alertes/${id}`)).body.status).toBe("expiree");
    expect((await p.get("/alertes/droit")).body).toEqual({ allowed: true });
  });
});

describe("récompense", () => {
  it("n'est éligible qu'avec aide confirmée, plainte, fautif retrouvé et preuves vérifiées", async () => {
    const { p, g, id } = await retained();
    await g.at(10);
    await g.post(`/moi/alertes/${id}/preuves`, { type: "video_horodatee", sha256: "a".repeat(64) });
    const witness = { firstName: "Léa", phone: "06 12 34 56 78" };
    expect((await g.post(`/moi/alertes/${id}/preuves`, { type: "temoin_independant", witness })).status).toBe(400); // sans accord
    await g.post(`/moi/alertes/${id}/preuves`, { type: "temoin_independant", witness, consent: true });
    const end = (await g.post(`/moi/alertes/${id}/terminer`)).body;
    expect(end.testimonyDue.alertId).toBe(id);
    expect(JSON.stringify(end)).not.toContain("06 12");
    expect((await g.post(`/moi/alertes/${id}/temoignage`, { actions: ["appel_17"], text: "J'ai attendu avec elle." })).body.testimonyDue).toBeNull();

    const status = async () => (await g.get("/moi/aides")).body[0].claim;
    expect((await status()).status).toBe("en_attente_plainte");
    await p.post(`/alertes/${id}/plainte`, { reference: "PV-123" });
    await p.post(`/alertes/${id}/confirmer`, { helped: true });
    expect((await status()).status).toBe("en_attente_enquete");
    await mod().post(`/moderation/alertes/${id}/fautif-retrouve`);
    expect((await status()).status).toBe("en_attente_preuve"); // déposées, mais pas encore vérifiées
    for (const type of ["presence_gps", "video_horodatee", "temoin_independant"]) {
      await mod().post(`/moderation/alertes/${id}/preuves`, { type, reference: "doc", moderatorId: "m1" });
    }
    expect(await status()).toMatchObject({ status: "eligible", amountCents: 2_000 });
  });
});

describe("démonstration", () => {
  it("déroule tout le parcours avec une alerte fictive", async () => {
    service = new GuardianService({ demo: true, activeSubscribers: () => 1_000, now: () => new Date(time) });
    app = createApp(store, { guardians: service });
    const g = await newGuardian();
    await g.at(0);
    const { alert } = (await g.post("/demo/alerte")).body;
    expect(alert.phase).toBe("proposee");
    await g.post(`/moi/alertes/${alert.id}/accepter`);
    wait(10_000);
    await g.at(0);
    expect((await g.post("/demo/arrivee")).body.alert.phase).toBe("sur_place");
    await g.post(`/moi/alertes/${alert.id}/terminer`);
    expect((await g.get("/moi/aides")).body[0].claim).toMatchObject({ status: "en_attente_enquete", complaintFiled: true, victimConfirmed: true });
    expect((await g.del("/moi")).status).toBe(204);
    expect((await g.get("/moi")).status).toBe(401);
  });
});
