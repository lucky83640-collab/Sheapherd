import { describe, expect, it } from "vitest";
import type { HelpAlert } from "../src/guardians/api";
import { bannerOf, situationOf, sms114 } from "../src/guardians/situation";

const now = Date.parse("2026-12-26T12:00:00Z");
const ago = (s: number) => new Date(now - s * 1000).toISOString();
const alert = (change: Partial<HelpAlert> = {}): HelpAlert => ({
  id: "a", status: "ouverte", createdAt: ago(60), noAnswer: false, guardian: null, codeWord: null, messages: [], helped: null, complaintRequired: false, ...change,
});
const guardian = (seen: number, arrived = false) => ({ firstName: "Karim", minutes: 3, silentForMs: seen * 1000, arrived });
const taken = (seen: number, arrived = false) => alert({ status: "prise_en_charge", guardian: guardian(seen, arrived), codeWord: "OLIVE" });

describe("ce que l'espace SOS peut affirmer", () => {
  it("n'annonce personne tant qu'aucun Gardien n'a été retenu", () => {
    expect(situationOf(alert(), now, now)).toBe("recherche");
    expect(situationOf(alert({ status: "prise_en_charge" }), now, now)).toBe("recherche");
  });
  it("dit clairement que personne ne répond", () => {
    expect(situationOf(alert({ noAnswer: true }), now, now)).toBe("personne");
    expect(situationOf(alert({ noAnswer: true }), now - 21_000, now)).toBe("inconnue");
  });
  it("annonce un Gardien seulement s'il donne des nouvelles", () => {
    expect(situationOf(taken(5), now, now)).toBe("en_route");
    expect(situationOf(taken(5, true), now, now)).toBe("sur_place");
    expect(situationOf(taken(90), now, now)).toBe("silencieux");
    expect(situationOf(taken(50), now - 15_000, now)).toBe("silencieux");
  });
  it("n'affirme plus rien quand le serveur ne répond plus, même avec un Gardien retenu", () => {
    expect(situationOf(taken(5), now - 21_000, now)).toBe("inconnue");
    expect(situationOf(alert(), now - 21_000, now)).toBe("inconnue");
    expect(situationOf(taken(5), now, now, true)).toBe("perdue");
  });
  it("garde l'état final d'une alerte terminée", () => {
    expect(situationOf(alert({ status: "resolue" }), 0, now)).toBe("terminee");
    expect(situationOf(alert({ status: "expiree" }), 0, now)).toBe("sans_reponse");
    expect(situationOf(alert({ status: "annulee" }), 0, now)).toBe("arretee");
  });
});

describe("rappel sur la carte pendant une alerte", () => {
  it("n'annonce quelqu'un que s'il a accepté et donne des nouvelles", () => {
    expect(bannerOf("en_route", null, "Karim")).toEqual({ tone: "good", text: "Karim a accepté" });
    for (const s of ["personne", "inconnue", "perdue", "silencieux", "sans_reponse"] as const) {
      expect(bannerOf(s, null, "Karim")).toMatchObject({ tone: "warning", text: expect.stringContaining("Appelle le 17") });
    }
    expect(bannerOf("aucune", null)).toBeNull();
    expect(bannerOf("arretee", null)).toBeNull();
  });
  it("dit que l'alerte n'est pas confirmée tant que le serveur n'a pas répondu", () => {
    expect(bannerOf("aucune", { phase: "envoi", failures: 0 })?.text).toBe("Envoi de l'alerte…");
    expect(bannerOf("aucune", { phase: "envoi", failures: 1 })).toMatchObject({ tone: "warning" });
  });
});

describe("SMS au 114", () => {
  const here = { lat: 43.294512, lng: 5.384567, accuracy: 9.6, timestamp: now };
  it("contient la position, au format de chaque téléphone", () => {
    expect(sms114(here, now, true)).toMatch(/^sms:114&body=/);
    expect(sms114(here, now, false)).toMatch(/^sms:114\?body=/);
    expect(decodeURIComponent(sms114(here, now, true))).toContain("(à 10 m près) : 43.29451,5.38457 https://maps.google.com/?q=43.29451,5.38457");
  });
  it("s'ouvre vide sans position, ou si elle est ancienne", () => {
    expect(sms114(null, now, true)).toBe("sms:114");
    expect(sms114(here, now + 121_000, true)).toBe("sms:114");
  });
});
