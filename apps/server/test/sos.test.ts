import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { ExpoPushSender, type Push, type PushSender } from "../src/guardians/push.js";
import { GuardianService, type ServiceOptions } from "../src/guardians/service.js";
import { SqliteStorage } from "../src/guardians/storage.js";
import { Store } from "../src/store.js";

/** Pannes et cas limites du SOS : ce qui arrive quand quelque chose se passe mal. */
const HERE = { lat: 43.2945, lng: 5.3845 };
const north = (m: number) => ({ lat: HERE.lat + m / 111_320, lng: HERE.lng });
const TOKEN = (n: number) => `ExponentPushToken[telephone-numero-${n}]`;
const CODE = "essai-marseille-2026";

const store = new Store();
let time: number;
let service: GuardianService;
let app: ReturnType<typeof createApp>;
let sent: Push[];

function start(options: Partial<ServiceOptions> = {}) {
  service = new GuardianService({ demo: false, testAlerts: true, activeSubscribers: () => 0, now: () => new Date(time), ...options });
  app = createApp(store, { guardians: service });
}
const push: PushSender = { send: async (pushes) => (sent.push(...pushes), pushes.map(() => "envoye" as const)) };
const as = (token: string) => {
  const send = (method: "get" | "post" | "put") => (path: string, body?: object) =>
    request(app)[method](`/entraide${path}`).set("Authorization", `Bearer ${token}`).send(body);
  return { get: send("get"), post: send("post"), put: send("put") };
};
async function person() {
  const p = as((await request(app).post("/entraide/personnes").send({ firstName: "Inès" })).body.token);
  await p.post("/abonnement", { provider: "test" });
  return p;
}
/** Gardien prêt ; avec un numéro de téléphone, il peut être prévenu app fermée. */
async function guardian(meters: number, phone?: number) {
  const { id, token } = service.registerGuardian("Karim", "1990-05-04");
  Object.assign(service.guardian(id), { identity: "verifiee", trained: true, charterVersion: "2026-12", available: true });
  const g = as(token);
  if (phone) await g.put("/moi/notifications", { token: TOKEN(phone) });
  const at = async (m: number) => (await g.post("/moi/signal", { position: north(m), accuracy: 5 })).body;
  await at(meters);
  return { ...g, id, at };
}
const pass = async (ms = 0) => {
  time += ms;
  service.tick();
  await service.sendPushes();
  return sent.splice(0).map((s) => s.token);
};

beforeEach(() => {
  time = Date.parse("2026-12-10T12:00:00Z");
  sent = [];
  start({ push });
});

describe("envoi répété de l'alerte", () => {
  it("ne crée qu'une alerte, même si la réponse se perd et que l'alerte s'est terminée entre-temps", async () => {
    const p = await person();
    const body = { position: HERE, accuracy: 5, requestId: "demande-0001" };
    const first = (await p.post("/alertes", body)).body;
    expect((await p.post("/alertes", body)).body.id).toBe(first.id);
    await p.post(`/alertes/${first.id}/arreter`);
    expect((await p.post("/alertes", body)).body).toMatchObject({ id: first.id, status: "annulee" });
    expect(service.alerts).toHaveLength(1);
  });

  it("annule une alerte dont l'app n'a jamais reçu la réponse", async () => {
    const p = await person();
    await p.post("/alertes", { position: HERE, requestId: "demande-0001" });
    expect((await p.post("/alertes/annuler", { requestId: "demande-0001" })).body.alert.status).toBe("annulee");
  });

  it("n'accepte plus une demande annulée qui arrive en retard, mais accepte la suivante", async () => {
    const p = await person();
    await p.post("/alertes/annuler", { requestId: "demande-0001" });
    expect((await p.post("/alertes", { position: HERE, requestId: "demande-0001" })).status).toBe(409);
    expect(service.alerts).toHaveLength(0);
    expect((await p.post("/alertes", { position: HERE, requestId: "demande-0002" })).status).toBe(201);
  });
});

describe("Gardiens impossibles à joindre", () => {
  it("n'attend pas une minute des Gardiens sans notification dont l'app est fermée", async () => {
    for (const m of [50, 60, 70]) await guardian(m);
    time += 5 * 60_000; // leurs apps ne donnent plus signe de vie
    await guardian(200, 1);
    const p = await person();
    await p.post("/alertes", { position: HERE, accuracy: 5 });
    expect(await pass()).toEqual([TOKEN(1)]);
  });

  it("montre quand même l'alerte à celui qui rouvre son app", async () => {
    const g = await guardian(50);
    time += 5 * 60_000;
    await (await person()).post("/alertes", { position: HERE, accuracy: 5 });
    expect((await g.at(50)).alert.phase).toBe("proposee");
  });

  it("remplace en 2 minutes un Gardien retenu qui ne répond plus, et dit qu'il ne vient plus", async () => {
    const p = await person();
    const [g] = [await guardian(100, 1), await guardian(200, 2)];
    const { id } = (await p.post("/alertes", { position: HERE, accuracy: 5 })).body;
    await g.post(`/moi/alertes/${id}/accepter`);
    await pass(10_000);
    expect((await p.get(`/alertes/${id}`)).body).toMatchObject({ status: "prise_en_charge", guardianLeft: false });
    expect(await pass(2 * 60_000 + 1)).toContain(TOKEN(2));
    expect((await p.get(`/alertes/${id}`)).body).toMatchObject({ status: "ouverte", guardian: null, guardianLeft: true });
  });
});

describe("notifications en panne", () => {
  it("réessaie quand l'envoi échoue de façon imprévue", async () => {
    let broken = true;
    start({ push: { send: async (pushes) => { if (broken) throw new Error("réponse illisible"); return push.send(pushes); } } });
    await guardian(100, 1);
    await (await person()).post("/alertes", { position: HERE, accuracy: 5 });
    await service.sendPushes().catch(() => undefined);
    broken = false;
    expect(await pass(2_000)).toEqual([TOKEN(1)]);
  });

  it("traite une réponse vide ou incomplète d'Expo comme une panne", async () => {
    const one: Push = { token: TOKEN(1), title: "a", body: "b", urgent: true, alertId: "x" };
    for (const reply of [{}, { data: [] }, { data: null }]) {
      const sender = new ExpoPushSender(undefined, async () => new Response(JSON.stringify(reply)));
      expect(await sender.send([one])).toEqual(["a_reessayer"]);
    }
  });
});

describe("position de la personne", () => {
  it("dit au Gardien depuis quand la position n'est plus à jour", async () => {
    const p = await person();
    const g = await guardian(100, 1);
    const { id } = (await p.post("/alertes", { position: HERE, accuracy: 5 })).body;
    await g.post(`/moi/alertes/${id}/accepter`);
    time += 90_000;
    expect((await g.at(100)).alert.positionAgeMs).toBe(90_000);
    await p.put(`/alertes/${id}/position`, { position: HERE, accuracy: 5 });
    expect((await g.at(100)).alert.positionAgeMs).toBe(0);
  });
});

describe("redémarrage du serveur", () => {
  let dir: string;
  let storage: SqliteStorage;
  const open = () => {
    storage = new SqliteStorage(join(dir, "entraide.db"), "ab".repeat(32));
    start({ push, storage });
  };
  const restart = (downMs: number) => {
    storage.close();
    time += downMs;
    open();
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sos-"));
    open();
  });
  afterEach(() => {
    storage.close();
    rmSync(dir, { recursive: true });
  });
  async function onTheWay() {
    const p = await person();
    const g = await guardian(100, 1);
    const { id } = (await p.post("/alertes", { position: HERE, accuracy: 5 })).body;
    await g.post(`/moi/alertes/${id}/accepter`);
    time += 10_000;
    await g.at(100);
    return { p, g, id };
  }

  it("n'écarte pas le Gardien retenu à cause de la panne du serveur, et le prévient de nouveau", async () => {
    const { p, id } = await onTheWay();
    restart(5 * 60_000);
    sent = [];
    expect(await pass()).toEqual([TOKEN(1)]);
    const view = (await p.get(`/alertes/${id}`)).body;
    expect(view.status).toBe("prise_en_charge");
    // Mais la personne sait que ces nouvelles sont anciennes.
    expect(view.guardian.silentForMs).toBeGreaterThanOrEqual(5 * 60_000);
  });

  it("ferme une alerte devenue trop vieille au lieu de relancer des Gardiens", async () => {
    const { p, id } = await onTheWay();
    restart(3 * 3_600_000);
    sent = [];
    service.tick();
    await service.sendPushes();
    expect(sent.map((s) => s.title).join()).not.toMatch(/besoin d'aide|retenu/);
    expect((await p.get(`/alertes/${id}`)).body).toMatchObject({ status: "expiree", complaintRequired: false });
    expect((await p.get("/alertes/droit")).body.allowed).toBe(true);
  });

  it("garde l'annulation d'une demande après un redémarrage", async () => {
    const p = await person();
    await p.post("/alertes/annuler", { requestId: "demande-0001" });
    restart(1_000);
    expect((await p.post("/alertes", { position: HERE, requestId: "demande-0001" })).status).toBe(409);
  });
});

describe("code d'essai", () => {
  const signUp = (path: string, body: object) => request(app).post(`/entraide${path}`).send(body);
  beforeEach(() => start({ push, accessCode: CODE }));

  it("est exigé pour créer un compte, côté personne et côté Gardien", async () => {
    expect((await request(app).get("/entraide/statut")).body.codeRequired).toBe(true);
    for (const [path, body] of [["/personnes", { firstName: "Inès" }], ["/gardiens", { firstName: "Karim", birthDate: "1990-05-04" }]] as const) {
      expect((await signUp(path, body)).body.reason).toBe("code_invalide");
      expect((await signUp(path, { ...body, code: "faux" })).status).toBe(403);
      expect((await signUp(path, { ...body, code: ` ${CODE} ` })).status).toBe(201);
    }
    expect([service.persons.size, service.guardians.size]).toEqual([1, 1]);
  });

  it("ne se devine pas en essayant beaucoup de codes", async () => {
    for (let i = 0; i < 20; i++) await signUp("/personnes", { firstName: "X", code: `faux${i}` });
    expect((await signUp("/personnes", { firstName: "X", code: CODE })).status).toBe(429);
    time += 10 * 60_000;
    expect((await signUp("/personnes", { firstName: "X", code: CODE })).status).toBe(201);
  });
});
