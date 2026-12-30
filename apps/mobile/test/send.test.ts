import { describe, expect, it, vi } from "vitest";

// api.ts lit l'adresse du serveur avec expo-constants, absent de ces tests.
vi.mock("../src/api", () => ({ API_URL: "http://localhost" }));
const { HelpError } = await import("../src/guardians/api");
const { GIVE_UP_MS, newRequestId, sendUntilAnswered } = await import("../src/guardians/send");
const { locate } = await import("../src/guardians/locate");

const offline = () => new HelpError(0, "Pas de connexion au serveur");

describe("envoi de l'alerte", () => {
  const clock = () => {
    let time = 0;
    const waits: number[] = [];
    return { waits, now: () => time, wait: async (ms: number) => void (waits.push(ms), (time += ms)) };
  };

  it("recommence jusqu'à la réponse, et dit combien d'essais ont échoué", async () => {
    const c = clock();
    const failures: number[] = [];
    let n = 0;
    const attempt = async () => {
      if (++n < 7) throw offline();
      return "partie";
    };
    expect(await sendUntilAnswered(attempt, { ...c, cancelled: () => false, onFailure: (f) => failures.push(f) })).toEqual({ done: true, value: "partie" });
    expect(failures).toEqual([1, 2, 3, 4, 5, 6]);
    expect(c.waits).toEqual([1_000, 2_000, 3_000, 5_000, 5_000, 5_000]);
  });

  it("ne répète pas un refus clair du serveur", async () => {
    const attempt = vi.fn(async () => {
      throw new HelpError(409, "Déjà utilisée", "limite_mensuelle");
    });
    await expect(sendUntilAnswered(attempt, { ...clock(), cancelled: () => false })).rejects.toMatchObject({ reason: "limite_mensuelle" });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("s'arrête dès l'annulation, et au bout de 15 minutes", async () => {
    let cancelled = false;
    const attempt = vi.fn(async () => {
      cancelled = true;
      throw offline();
    });
    expect(await sendUntilAnswered(attempt, { ...clock(), cancelled: () => cancelled })).toEqual({ done: false, why: "annule" });
    expect(attempt).toHaveBeenCalledTimes(1);
    const c = clock();
    const always = async () => {
      throw offline();
    };
    expect(await sendUntilAnswered(always, { ...c, cancelled: () => false })).toEqual({ done: false, why: "trop_long" });
    expect(c.now()).toBeGreaterThanOrEqual(GIVE_UP_MS);
  });

  it("donne à chaque demande un numéro accepté par le serveur", () => {
    const ids = Array.from({ length: 500 }, () => newRequestId());
    expect(new Set(ids).size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[\w-]{8,64}$/);
  });
});

describe("position jointe à l'alerte", () => {
  const at = (accuracy: number) => ({ coords: { latitude: 43.3, longitude: 5.4, accuracy } });
  const phone = (change = {}) => ({ allowed: async () => true, current: async () => at(8), lastKnown: async () => null, ...change });

  it("part tout de suite avec une position toute récente", async () => {
    const current = vi.fn();
    expect(await locate(phone({ lastKnown: async () => at(12), current }))).toEqual({ position: { lat: 43.3, lng: 5.4 }, accuracy: 12 });
    expect(current).not.toHaveBeenCalled();
  });
  it("se rabat sur la dernière position connue si le GPS ne répond pas", async () => {
    const lastKnown = async (maxAge: number) => (maxAge > 60_000 ? at(90) : null);
    expect((await locate(phone({ current: () => new Promise(() => undefined), lastKnown }), 10)).accuracy).toBe(90);
  });
  it("explique ce qui bloque, sans jamais envoyer une position inutilisable", async () => {
    await expect(locate(phone({ allowed: async () => false }))).rejects.toMatchObject({ inSettings: true });
    await expect(locate(phone({ current: async () => at(3_000) }))).rejects.toThrow("Position exacte");
    await expect(locate(phone({ current: async () => { throw new Error("GPS"); }, lastKnown: async () => { throw new Error("GPS"); } }))).rejects.toThrow("introuvable");
  });
});
