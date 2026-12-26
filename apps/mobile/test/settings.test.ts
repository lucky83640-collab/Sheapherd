import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, zoneAlert } from "../src/settings/settings";

describe("parseSettings", () => {
  it("reprend les valeurs de départ quand rien n'est enregistré ou lisible", () => {
    for (const raw of [undefined, null, "", "{", "null", "3"]) expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("relit ce qui a été enregistré", () => {
    const saved = { showZones: false, showLegend: false, zoneAlerts: false, alertLevel: 4, vibration: false };
    expect(parseSettings(JSON.stringify(saved))).toEqual(saved);
  });

  it("ignore seulement les valeurs non valables", () => {
    expect(parseSettings(JSON.stringify({ showLegend: false, alertLevel: 7, vibration: "oui" }))).toEqual({
      ...DEFAULT_SETTINGS,
      showLegend: false,
    });
  });
});

describe("zoneAlert", () => {
  const s = DEFAULT_SETTINGS;

  it("se tait au premier niveau connu, sans changement, ou sous le seuil", () => {
    expect(zoneAlert(null, 4, s)).toBeNull();
    expect(zoneAlert(3, 3, s)).toBeNull();
    expect(zoneAlert(0, 1, s)).toBeNull();
  });

  it("avertit à l'entrée, quand le niveau monte encore, et à la sortie", () => {
    expect(zoneAlert(1, 2, s)).toEqual({ kind: "enter", vibrate: false });
    expect(zoneAlert(2, 3, s)).toEqual({ kind: "enter", vibrate: true });
    expect(zoneAlert(3, 2, s)).toBeNull();
    expect(zoneAlert(2, 1, s)).toEqual({ kind: "leave", vibrate: false });
  });

  it("suit le niveau choisi", () => {
    const high = { ...s, alertLevel: 4 as const };
    expect(zoneAlert(1, 3, high)).toBeNull();
    expect(zoneAlert(3, 1, high)).toBeNull();
    expect(zoneAlert(3, 4, high)).toEqual({ kind: "enter", vibrate: true });
    expect(zoneAlert(4, 3, high)).toEqual({ kind: "leave", vibrate: false });
  });

  it("respecte l'arrêt des alertes et des vibrations", () => {
    expect(zoneAlert(1, 4, { ...s, zoneAlerts: false })).toBeNull();
    expect(zoneAlert(1, 4, { ...s, vibration: false })).toEqual({ kind: "enter", vibrate: false });
  });
});
