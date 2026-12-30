import request from "supertest";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { distanceMeters } from "@sheapherd/core";
import { createApp } from "../src/app.js";
import { ExpoPushSender, type Push, type PushResult } from "../src/guardians/push.js";
import { GuardianService, type ServiceOptions } from "../src/guardians/service.js";
import { SqliteStorage } from "../src/guardians/storage.js";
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

async function newPerson(subscribed = true) {
  const p = as((await request(app).post("/entraide/personnes").send({ firstName: "Inès" })).body.token);
  if (subscribed) await p.post("/abonnement", { provider: "test" });
  return p;
}

async function newGuardian(firstName = "Karim") {
  const { id, token } = (await request(app).post("/entraide/gardiens").send({ firstName, birthDate: "1990-05-04" })).body;
  const g = as(token);
  await g.post("/moi/identite");
  await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true, adult: true });
  await g.post("/moi/formation", { answers: { q1: 1, q2: 0, q3: 2 } });
  await g.post("/moi/charte", { version: "2026-12" });
  await g.put("/moi/disponibilite", { available: true });
  return { ...g, id, at: async (m: number, accuracy = 5) => (await g.post("/moi/signal", { position: north(m), accuracy })).body };
}

/** Alerte prise en charge par un Gardien à 150 m. */
async function retained() {
  const p = await newPerson();
  const g = await newGuardian();
  const alert = (await p.post("/alertes", { position: VICTIM })).body;
  await g.at(150);
  await g.post(`/moi/alertes/${alert.id}/accepter`);
  wait(10_000);
  expect((await g.at(150)).alert.phase).toBe("retenu");
  return { p, g, id: alert.id as string };
}

function start(options: Partial<ServiceOptions> = {}) {
  service = new GuardianService({ demo: false, testAlerts: true, activeSubscribers: () => 1_000, now: () => new Date(time), ...options });
  app = createApp(store, { guardians: service, moderationToken: "secret-mod" });
}

beforeEach(() => {
  time = Date.parse("2026-12-10T12:00:00Z");
  start();
});

describe("inscription du Gardien", () => {
  it("n'ouvre la disponibilité qu'après toutes les étapes, avec une identité validée par la modération", async () => {
    const { id, token } = (await request(app).post("/entraide/gardiens").send({ firstName: "Karim", birthDate: "1990-05-04" })).body;
    const g = as(token);
    expect((await g.post("/moi/identite")).body.identity).toBe("en_attente");
    expect((await g.post("/moi/formation", { answers: { q1: 0, q2: 0, q3: 2 } })).status).toBe(422);
    await g.post("/moi/formation", { answers: { q1: 1, q2: 0, q3: 2 } });
    await g.post("/moi/charte", { version: "2026-12" });
    expect((await g.put("/moi/disponibilite", { available: true })).status).toBe(403);
    await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true, adult: true });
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

describe("âge minimum", () => {
  const signUp = (birthDate?: string) => request(app).post("/entraide/gardiens").send({ firstName: "Léo", birthDate });

  it("refuse poliment avant 18 ans, sans rien garder", async () => {
    const refused = await signUp("2008-12-11"); // 18 ans demain
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ reason: "trop_jeune", error: expect.stringContaining("au moins 18 ans") });
    expect(service.guardians.size).toBe(0);
    expect((await signUp("2008-12-10")).status).toBe(201);
  });

  it("exige une vraie date, et n'enregistre pas la date", async () => {
    for (const d of [undefined, "", "2008-02-31", "2030-01-01"]) expect((await signUp(d)).status).toBe(400);
    const { token } = (await signUp("1990-05-04")).body;
    expect((await as(token).get("/moi")).body).toMatchObject({ age: "declare", minAge: 18 });
    expect(JSON.stringify([...service.guardians.values()])).not.toContain("1990");
  });

  it("fait confirmer l'âge avec l'identité", async () => {
    const { id, token } = (await signUp("1990-05-04")).body;
    const g = as(token);
    await g.post("/moi/identite");
    expect((await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true })).status).toBe(400);
    await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true, adult: false });
    expect((await g.get("/moi")).body).toMatchObject({ identity: "refusee", ready: false });
    await mod().post(`/moderation/gardiens/${id}/identite`, { approved: true, adult: true });
    expect((await g.get("/moi")).body).toMatchObject({ identity: "verifiee", age: "verifie" });
  });

  it("met en pause un Gardien déjà inscrit jusqu'à ce que son âge soit déclaré", async () => {
    const old = (id: string) => {
      const { age: _age, ...before } = service.guardians.get(id)!;
      return { kind: "gardien" as const, id, value: before };
    };
    const [adult, minor] = [await newGuardian("Majeur"), await newGuardian("Mineur")];
    await adult.at(100);
    const tokens = [...(service as unknown as { tokens: Map<string, unknown> }).tokens].map(([id, value]) => ({ kind: "jeton" as const, id, value }));
    const records = [old(adult.id), old(minor.id), ...tokens];
    start({ storage: { load: () => records, save: () => undefined, close: () => undefined } });
    expect((await adult.get("/moi")).body).toMatchObject({ age: "a_declarer", ready: false, available: false, trained: true });
    expect((await adult.put("/moi/disponibilite", { available: true })).status).toBe(403);
    expect((await adult.post("/moi/age", { birthDate: "1990-05-04" })).body).toMatchObject({ age: "declare", ready: true });
    expect((await adult.put("/moi/disponibilite", { available: true })).status).toBe(200);
    expect((await minor.post("/moi/age", { birthDate: "2012-01-01" })).body.reason).toBe("trop_jeune");
    expect((await minor.get("/moi")).status).toBe(401);
  });
});

describe("alerte", () => {
  it("ne montre qu'une zone approximative tant que le Gardien n'est pas retenu", async () => {
    const p = await newPerson();
    const [near, far] = [await newGuardian("Près"), await newGuardian("Loin")];
    const alert = (await p.post("/alertes", { position: VICTIM })).body;
    const seen = await far.at(160);
    await near.at(80);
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
    const chosen = (await near.at(80)).alert;
    expect(chosen).toMatchObject({ phase: "retenu", position: VICTIM, firstName: "Inès" });
    expect((await far.at(160)).alert).toBeNull();
    expect((await far.post(`/moi/alertes/${alert.id}/messages`, { text: "?" })).status).toBe(404);
    const view = (await p.get(`/alertes/${alert.id}`)).body;
    expect(view.guardian.firstName).toBe("Près");
    expect(view.codeWord).toBe(chosen.codeWord);
  });

  it("n'alerte pas un Gardien trop loin, indisponible ou hors horaires", async () => {
    const p = await newPerson();
    const g = await newGuardian();
    await p.post("/alertes", { position: VICTIM, accuracy: 5 });
    expect((await g.at(560)).alert).toBeNull();
    // Ce Gardien a choisi de ne pas aller plus loin que 200 m.
    await g.put("/moi/disponibilite", { radiusMeters: 200 });
    expect((await g.at(250)).alert).toBeNull();
    expect((await g.at(150)).alert).not.toBeNull();
    await g.put("/moi/disponibilite", { hours: { start: 18, end: 23 } }); // il est 13 h à Paris
    expect((await g.at(150)).alert).toBeNull();
    await g.put("/moi/disponibilite", { hours: { start: 0, end: 0 }, available: false });
    expect((await g.at(150)).alert).toBeNull();
    expect(service.guardians.get(g.id)!.position).toBeNull();
  });

  it("repropose l'alerte si le Gardien renonce ou ne répond plus", async () => {
    const { p, g, id } = await retained();
    const other = await newGuardian("Autre");
    await g.post(`/moi/alertes/${id}/abandonner`);
    expect((await g.at(150)).alert).toBeNull();
    expect((await other.at(160)).alert.phase).toBe("proposee");
    await other.post(`/moi/alertes/${id}/accepter`);
    wait(10_000);
    expect((await other.at(160)).alert.phase).toBe("retenu");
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
    expect((await request(app).get("/entraide/statut")).body).toEqual({ alerts: "ferme", maxMeters: 500, guardianMinAge: 18, codeRequired: false });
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

  it("dit vite quand personne n'est assez proche ou ne répond", async () => {
    const p = await newPerson();
    const { id } = (await p.post("/alertes", { position: VICTIM })).body;
    const noAnswer = async () => (await p.get(`/alertes/${id}`)).body.noAnswer;
    wait(59_000);
    expect(await noAnswer()).toBe(false);
    wait(1_000);
    expect(await noAnswer()).toBe(true);
    const g = await newGuardian();
    await g.at(100);
    await g.post(`/moi/alertes/${id}/accepter`);
    expect(await noAnswer()).toBe(false);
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

describe("abonnement", () => {
  it("ouvre l'alerte, et reste valable jusqu'à la fin du mois commencé après un arrêt", async () => {
    const p = await newPerson(false);
    expect((await p.get("/abonnement")).body).toEqual({ active: false, provider: null, endsAt: null, alert: { allowed: false, reason: "abonnement_requis" } });
    const refused = await p.post("/alertes", { position: VICTIM });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ reason: "abonnement_requis", error: expect.stringContaining("Le 17 et le 112 restent disponibles") });

    expect((await p.post("/abonnement", { provider: "test" })).body).toEqual({ active: true, provider: "test", endsAt: null, alert: { allowed: true } });
    expect((await p.del("/abonnement")).body).toMatchObject({ active: true, endsAt: "2027-01-10T12:00:00.000Z" });
    expect((await p.post("/alertes", { position: VICTIM })).status).toBe(201);
    time = Date.parse("2027-01-10T12:00:00Z");
    expect((await p.get("/abonnement")).body).toMatchObject({ active: false, alert: { reason: "abonnement_requis" } });
  });

  it("refuse tout achat non vérifié, et l'abonnement d'essai hors essais", async () => {
    const p = await newPerson(false);
    expect((await p.post("/abonnement", { provider: "apple" })).status).toBe(501);
    start({ testAlerts: false });
    expect((await (await newPerson(false)).post("/abonnement", { provider: "test" })).status).toBe(403);
  });

  it("efface le compte, sauf pendant une alerte", async () => {
    const { p, g, id } = await retained();
    expect((await p.del("/compte")).status).toBe(409);
    await g.at(10);
    await g.post(`/moi/alertes/${id}/terminer`);
    expect((await p.del("/compte")).status).toBe(204);
    expect((await p.get("/abonnement")).status).toBe(401);
    expect(JSON.stringify([...service.persons.values()])).not.toContain("Inès");
    expect((await g.get("/moi/aides")).body[0]).toMatchObject({ alertId: id, firstName: null });
  });
});

const TOKEN = (n: number) => `ExponentPushToken[appareil-numero-${n}]`;

describe("notifications", () => {
  let sent: Push[];
  let answer: PushResult;
  const titles = () => sent.splice(0).map((p) => `${p.token.slice(-2, -1)} ${p.title}`);
  const pass = async (ms = 0) => {
    wait(ms);
    service.tick();
    await service.sendPushes();
    return titles();
  };
  const withPush = async (n: number, meters: number) => {
    const g = await newGuardian(`G${n}`);
    expect((await g.put("/moi/notifications", { token: TOKEN(n) })).body).toMatchObject({ notifications: true });
    await g.at(meters);
    return g;
  };

  beforeEach(() => {
    sent = [];
    answer = "envoye";
    start({ push: { send: async (pushes) => (sent.push(...pushes), pushes.map(() => answer)) } });
  });

  it("prévient les Gardiens à moins de 500 m, une seule fois, et jamais plus loin", async () => {
    const p = await newPerson();
    await withPush(1, 150);
    await withPush(2, 480);
    const near = await withPush(3, 480);
    await near.put("/moi/disponibilite", { radiusMeters: 200 });
    await withPush(4, 570);
    await p.post("/alertes", { position: VICTIM, accuracy: 5 });
    await service.sendPushes();
    expect(sent[0]).toMatchObject({ token: TOKEN(1), title: "TEST · Quelqu'un a besoin d'aide", urgent: true });
    expect(JSON.stringify(sent)).not.toMatch(/Inès|43\.|5\.3/);
    expect(titles()).toEqual(["1 TEST · Quelqu'un a besoin d'aide", "2 TEST · Quelqu'un a besoin d'aide"]);
    expect(await pass(60_000)).toEqual([]);
    expect(await pass(10 * 60_000)).toEqual([]);
  });

  it("contacte les 3 plus proches, puis les suivants après 1 minute, et le suivant dès un refus", async () => {
    const alerted = (n: number) => `${n} TEST · Quelqu'un a besoin d'aide`;
    const p = await newPerson();
    const g: Awaited<ReturnType<typeof withPush>>[] = [];
    // Inscrits dans le désordre : seul l'éloignement compte.
    for (const [n, meters] of [[1, 450], [2, 100], [3, 400], [4, 200], [5, 350], [6, 300], [7, 480]]) g[n] = await withPush(n, meters);
    const { id } = (await p.post("/alertes", { position: VICTIM, accuracy: 5 })).body;
    expect(await pass()).toEqual([alerted(2), alerted(4), alerted(6)]);
    // Ceux qui attendent leur tour ne voient rien, même app ouverte.
    expect((await g[5].at(350)).alert).toBeNull();
    expect((await g[5].post(`/moi/alertes/${id}/accepter`)).status).toBe(409);
    await g[4].post(`/moi/alertes/${id}/refuser`);
    await service.sendPushes();
    expect(titles()).toEqual([alerted(5)]);
    expect(await pass(59_000)).toEqual([]);
    expect(await pass(1_000)).toEqual([alerted(3), alerted(1), alerted(7)]);
    // Un Gardien du premier groupe peut encore accepter.
    expect((await g[6].post(`/moi/alertes/${id}/accepter`)).body.alert.phase).toBe("attente");
    expect(await pass(10_000)).toEqual(["6 TEST · Tu es retenu"]);
  });

  it("remplace un Gardien contacté qui se met en pause", async () => {
    const p = await newPerson();
    const g = [await withPush(1, 100), await withPush(2, 150), await withPush(3, 200)];
    await withPush(4, 250);
    await p.post("/alertes", { position: VICTIM, accuracy: 5 });
    expect(await pass()).toHaveLength(3);
    await g[1].put("/moi/disponibilite", { available: false });
    expect(await pass()).toEqual(["4 TEST · Quelqu'un a besoin d'aide"]);
  });

  it("dit qui est retenu, qui ne l'est pas, et quand c'est terminé", async () => {
    const p = await newPerson();
    const [a, b] = [await withPush(1, 150), await withPush(2, 160)];
    const { id } = (await p.post("/alertes", { position: VICTIM })).body;
    await pass();
    await b.post(`/moi/alertes/${id}/accepter`);
    await a.post(`/moi/alertes/${id}/accepter`);
    expect(await pass(10_000)).toEqual(["1 TEST · Tu es retenu", "2 TEST · Un autre Gardien y va"]);
    await p.post(`/alertes/${id}/messages`, { text: "Je suis devant la pharmacie" });
    await service.sendPushes();
    expect(JSON.stringify(sent)).not.toContain("pharmacie");
    expect(titles()).toEqual(["1 TEST · Nouveau message"]);
    await p.post(`/alertes/${id}/arreter`);
    expect(await pass()).toEqual(["1 TEST · L'alerte est terminée"]);
  });

  it("relance les autres quand le Gardien retenu renonce", async () => {
    const p = await newPerson();
    const [a] = [await withPush(1, 150), await withPush(2, 160)];
    const { id } = (await p.post("/alertes", { position: VICTIM })).body;
    await pass();
    await a.post(`/moi/alertes/${id}/accepter`);
    await pass(10_000);
    await a.post(`/moi/alertes/${id}/abandonner`);
    expect(await pass()).toEqual(["2 TEST · Quelqu'un a besoin d'aide"]);
  });

  it("n'écarte pas un Gardien proche à cause d'un GPS imprécis, et le prévient s'il se rapproche", async () => {
    const p = await newPerson();
    const g = await withPush(1, 520);
    await p.post("/alertes", { position: VICTIM, accuracy: 5 });
    expect(await pass(30_000)).toEqual([]);
    await g.at(470);
    expect(await pass()).toEqual(["1 TEST · Quelqu'un a besoin d'aide"]);
    const blurred = await withPush(2, 530);
    await blurred.at(530, 5);
    await blurred.at(572, 5);
    await blurred.at(530, 45);
    expect(await pass()).toEqual(["2 TEST · Quelqu'un a besoin d'aide"]);
  });

  it("n'aide pas à retrouver la personne en essayant beaucoup de positions", async () => {
    const p = await newPerson();
    const g = await newGuardian();
    await p.post("/alertes", { position: VICTIM, accuracy: 5 });
    for (let i = 0; i < 20; i++) await g.at(2_000 - i * 50); // loin de la zone : rien à apprendre, donc pas compté
    for (let i = 0; i < 12; i++) expect((await g.at(i % 2 ? 560 : 620)).alert).toBeNull();
    expect((await g.at(100)).alert).toBeNull();
  });

  it("prévient le Gardien que sa position manque, et l'efface", async () => {
    const g = await withPush(1, 150);
    expect(await pass(30 * 60_000)).toEqual([]);
    expect(await pass(1_000)).toEqual(["1 TEST · Tu ne reçois plus les alertes"]);
    expect(service.guardians.get(g.id)!.position).toBeNull();
    expect(await pass(60_000)).toEqual([]);
  });

  it("ne prévient ni un Gardien indisponible, ni une position trop vieille, ni une alerte déjà arrêtée", async () => {
    const [off] = [await withPush(1, 150), await withPush(2, 150)];
    await off.put("/moi/disponibilite", { available: false });
    expect(await pass(3_600_000)).toEqual(["2 TEST · Tu ne reçois plus les alertes"]);
    const fresh = await withPush(3, 150);
    const p = await newPerson();
    const { id } = (await p.post("/alertes", { position: VICTIM })).body;
    await p.post(`/alertes/${id}/arreter`);
    expect(await pass()).toEqual([]);
    await p.post("/alertes", { position: VICTIM });
    expect(await pass()).toEqual(["3 TEST · Quelqu'un a besoin d'aide"]);
    expect(JSON.stringify((await fresh.get("/moi")).body)).not.toContain("ExponentPushToken");
  });

  it("envoie une alerte fictive après un délai, pour essayer app fermée avec un seul téléphone", async () => {
    start({ demo: true, push: service.options.push });
    const g = await withPush(1, 0);
    expect((await g.post("/demo/alerte", { delaySeconds: 15 })).body.alert).toBeNull();
    expect(await pass(14_000)).toEqual([]);
    expect(await pass(1_000)).toEqual(["1 TEST · Quelqu'un a besoin d'aide"]);
  });

  it("réessaie après une panne, et oublie un téléphone qui n'existe plus", async () => {
    const g = await withPush(1, 150);
    const p = await newPerson();
    answer = "a_reessayer";
    await p.post("/alertes", { position: VICTIM });
    expect(await pass()).toHaveLength(1);
    expect(await pass(1_000)).toHaveLength(0);
    answer = "jeton_invalide";
    expect(await pass(1_000)).toHaveLength(1);
    expect((await g.get("/moi")).body.notifications).toBe(false);
  });

  it("n'attache un téléphone qu'au dernier compte connecté, et refuse un jeton mal formé", async () => {
    const first = await withPush(1, 150);
    const second = await newGuardian();
    await second.put("/moi/notifications", { token: TOKEN(1) });
    expect((await first.get("/moi")).body.notifications).toBe(false);
    expect((await second.put("/moi/notifications", { token: "https://exemple.fr" })).status).toBe(400);
    expect((await second.put("/moi/notifications", { token: null })).body.notifications).toBe(false);
  });
});

describe("envoi par Expo", () => {
  const push = (n: number): Push => ({ token: TOKEN(n), title: "t", body: "b", urgent: true, alertId: "a1" });
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status });

  it("envoie par lots de 100 et lit le résultat de chaque téléphone", async () => {
    const calls: { headers: Record<string, string>; body: Record<string, unknown>[] }[] = [];
    const sender = new ExpoPushSender("cle", (async (_url, init) => {
      const body = JSON.parse(init!.body as string);
      calls.push({ headers: init!.headers as Record<string, string>, body });
      return reply(body.map((_: unknown, i: number) => (i === 1 ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: `r${i}` })));
    }) as typeof fetch);
    const results = await sender.send(Array.from({ length: 120 }, (_, i) => push(i)));
    expect(calls.map((c) => c.body.length)).toEqual([100, 20]);
    expect(calls[0].headers.Authorization).toBe("Bearer cle");
    expect(calls[0].body[0]).toMatchObject({ to: TOKEN(0), priority: "high", interruptionLevel: "time-sensitive", channelId: "alertes", data: { alertId: "a1" } });
    expect(results.slice(0, 3)).toEqual(["envoye", "jeton_invalide", "envoye"]);
  });

  it("distingue une panne passagère d'un refus", async () => {
    const result = async (request: () => Promise<Response>) => (await new ExpoPushSender(undefined, request as typeof fetch).send([push(1)]))[0];
    expect(await result(async () => reply(null, 503))).toBe("a_reessayer");
    expect(await result(async () => Promise.reject(new Error("réseau")))).toBe("a_reessayer");
    expect(await result(async () => reply(null, 400))).toBe("refuse");
  });

  it("relit les accusés 15 minutes plus tard pour trouver les téléphones disparus", async () => {
    let clock = 0;
    const sender = new ExpoPushSender(
      undefined,
      (async (url: string) =>
        url.endsWith("/send")
          ? reply([{ status: "ok", id: "r1" }, { status: "ok", id: "r2" }])
          : reply({ r1: { status: "ok" }, r2: { status: "error", details: { error: "DeviceNotRegistered" } } })) as typeof fetch,
      () => clock,
    );
    await sender.send([push(1), push(2)]);
    expect(await sender.deadTokens()).toEqual([]);
    clock = 15 * 60_000;
    expect(await sender.deadTokens()).toEqual([TOKEN(2)]);
    expect(await sender.deadTokens()).toEqual([]);
  });
});

describe("enregistrement durable", () => {
  const KEY = "ab".repeat(32);
  let dir: string;
  let file: string;
  let storage: SqliteStorage;
  const restart = (key = KEY) => {
    storage.close();
    storage = new SqliteStorage(file, key);
    start({ storage });
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "entraide-"));
    file = join(dir, "entraide.db");
    storage = new SqliteStorage(file, KEY);
    start({ storage });
  });
  afterEach(() => {
    storage.close();
    rmSync(dir, { recursive: true });
  });

  it("reprend une aide en cours après un redémarrage, avec les mêmes comptes", async () => {
    const { p, g, id } = await retained();
    const before = (await p.get(`/alertes/${id}`)).body;
    restart();
    expect((await p.get(`/alertes/${id}`)).body).toEqual(before);
    expect((await p.get("/abonnement")).body.active).toBe(true);
    expect((await g.at(10)).alert).toMatchObject({ phase: "sur_place", firstName: "Inès" });
    await g.post(`/moi/alertes/${id}/terminer`);
    restart();
    expect((await p.get("/alertes/droit")).body.reason).toBe("plainte_requise");
    expect(service.alerts[0]).toMatchObject({ position: null, fuzzy: null });
    await g.del("/moi");
    restart();
    expect((await g.get("/moi")).status).toBe(401);
  });

  it("chiffre le fichier et le réserve au serveur", async () => {
    await retained();
    const raw = readFileSync(file).toString("latin1");
    for (const secret of ["In\u00c3\u00a8s", "Karim", "43.29", "firstName"]) expect(raw).not.toContain(secret);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("refuse de démarrer avec une mauvaise clé, sans rien effacer", async () => {
    const p = await newPerson();
    expect(() => new SqliteStorage(file, "")).toThrow("SHEAPHERD_DATA_KEY");
    expect(() => restart("cd".repeat(32))).toThrow("illisibles");
    restart();
    expect((await p.get("/abonnement")).status).toBe(200);
  });

  it("ne confirme rien quand l'enregistrement échoue", async () => {
    storage.save = () => {
      throw new Error("disque plein");
    };
    expect((await request(app).post("/entraide/personnes").send({ firstName: "Inès" })).status).toBe(500);
  });
});

describe("position des Gardiens", () => {
  /** Toutes les clés et tous les nombres d'une réponse, à n'importe quelle profondeur. */
  const flatten = (value: unknown, path = ""): [string, unknown][] =>
    value !== null && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => [[`${path}.${k}`, null] as [string, unknown], ...flatten(v, `${path}.${k}`)]) : [[path, value]];
  const expectNoPosition = (body: unknown) => {
    for (const [path, value] of flatten(body)) {
      expect(path).not.toMatch(/position|lat$|lng$|distance|meters|accuracy|zone|notified|offered|candidate|checks|count/i);
      if (typeof value === "number") expect(Number.isInteger(value), `${path} trop précis`).toBe(true);
    }
  };

  it("n'est jamais envoyée à la personne aidée, à aucune étape", async () => {
    const p = await newPerson();
    const g = await newGuardian();
    await g.at(250);
    const { id } = (await p.post("/alertes", { position: VICTIM, accuracy: 5 })).body;
    const check = async () => {
      const views = [await p.get(`/alertes/${id}`), await p.get("/alertes/derniere"), await p.put(`/alertes/${id}/position`, { position: VICTIM, accuracy: 5 })];
      for (const v of views) expectNoPosition(v.body);
      return views[0].body;
    };
    await check();
    wait(30_000);
    await g.at(250);
    await g.post(`/moi/alertes/${id}/accepter`);
    await check();
    wait(10_000);
    await g.at(250);
    const view = await check();
    expect(Object.keys(view.guardian).sort()).toEqual(["arrived", "firstName", "minutes", "silentForMs"]);
    expect(view.guardian.minutes).toBe(5); // 250 m et 30 % de détour
    // Se rapprocher ne change rien avant une minute.
    await g.at(120);
    expect((await check()).guardian.minutes).toBe(5);
    wait(60_000);
    await g.at(120);
    expect((await check()).guardian.minutes).toBe(2);
    await g.at(10);
    expect((await check()).guardian).toMatchObject({ arrived: true, minutes: null });
    await p.post(`/alertes/${id}/arreter`);
    expectNoPosition((await p.get(`/alertes/${id}`)).body);
  });

  it("n'est jamais envoyée aux autres Gardiens, ni même renvoyée au Gardien lui-même", async () => {
    const { g } = await retained();
    const other = await newGuardian("Autre");
    const there = JSON.stringify(north(150).lat);
    const replies = [await other.at(100), (await other.get("/moi/etat")).body, (await other.get("/moi/aides")).body, (await other.get("/moi")).body, (await g.get("/moi")).body, (await g.get("/moi/etat")).body];
    for (const body of replies) expect(JSON.stringify(body)).not.toContain(there);
    expect(JSON.stringify(replies.slice(0, 4))).not.toContain("Karim");
  });

  it("ne se devine pas : la personne lit la même chose qu'il y ait un Gardien à portée ou non", async () => {
    const watch = async (near: boolean) => {
      start();
      time = Date.parse("2026-12-10T12:00:00Z");
      const p = await newPerson();
      const g = await newGuardian();
      await g.at(near ? 100 : 5_000);
      const { id } = (await p.post("/alertes", { position: VICTIM, accuracy: 5 })).body;
      const seen: unknown[] = [];
      for (let i = 0; i < 12; i++) {
        wait(10_000);
        await g.at(near ? 100 : 5_000);
        const { id: _id, ...view } = (await p.get(`/alertes/${id}`)).body;
        seen.push(view);
      }
      return seen;
    };
    expect(await watch(true)).toEqual(await watch(false));
  });
});
