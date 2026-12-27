import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appNameFor } from "../src/appNameRule";

const read = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

describe("Nom de l'app des Gardiens", () => {
  it("suit la première langue proposée par l'app, sinon l'anglais", () => {
    expect(appNameFor(["fr"])).toBe("Berger");
    expect(appNameFor(["de", "fr", "en"])).toBe("Berger");
    expect(appNameFor(["en", "fr"])).toBe("Shepherd");
    expect(appNameFor(["ja"])).toBe("Shepherd");
    expect(appNameFor([null])).toBe("Shepherd");
    expect(appNameFor([])).toBe("Shepherd");
  });

  it("est le même sous l'icône", () => {
    for (const lang of ["fr", "en"]) {
      const name = `${appNameFor([lang])} Gardien`;
      const { ios, android } = read(`locales/${lang}.json`);
      expect([ios.CFBundleDisplayName, ios.CFBundleName, android.app_name]).toEqual([name, name, name]);
    }
    expect(read("app.json").expo.name).toBe(`${appNameFor([])} Gardien`);
  });
});
