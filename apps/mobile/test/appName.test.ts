import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appNameFor } from "../src/appNameRule";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("Nom de l'app", () => {
  it("est Berger en français et Shepherd ailleurs", () => {
    expect(appNameFor(["fr"])).toBe("Berger");
    expect(appNameFor(["en"])).toBe("Shepherd");
    expect(appNameFor(["ja"])).toBe("Shepherd");
    expect(appNameFor([null])).toBe("Shepherd");
    expect(appNameFor([])).toBe("Shepherd");
  });

  it("suit l'ordre des langues, comme le système", () => {
    expect(appNameFor(["en", "fr"])).toBe("Shepherd");
    expect(appNameFor(["de", "fr", "en"])).toBe("Berger");
  });

  it("est le même sous l'icône et dans le widget", () => {
    for (const lang of ["fr", "en"]) {
      const name = appNameFor([lang]);
      const { ios, android } = JSON.parse(read(`locales/${lang}.json`));
      expect([ios.CFBundleDisplayName, ios.CFBundleName, android.app_name]).toEqual([name, name, name]);
      expect(read(`targets/widget/${lang}.lproj/InfoPlist.strings`)).toContain(`"CFBundleDisplayName" = "${name}";`);
    }
    expect(JSON.parse(read("app.json")).expo.name).toBe(appNameFor([]));
  });
});
