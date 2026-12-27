import { describe, expect, it } from "vitest";
import type { HelpAlert } from "../src/guardians/api";
import { situationOf } from "../src/guardians/situation";

const now = Date.parse("2026-12-26T12:00:00Z");
const ago = (s: number) => new Date(now - s * 1000).toISOString();
const alert = (change: Partial<HelpAlert> = {}): HelpAlert => ({
  id: "a", status: "ouverte", createdAt: ago(60), noAnswer: false, guardian: null, codeWord: null, messages: [], helped: null, complaintRequired: false, ...change,
});
const guardian = (seen: number, arrived = false) => ({ firstName: "Karim", position: null, silentForMs: seen * 1000, arrived });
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
