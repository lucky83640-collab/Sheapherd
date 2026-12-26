import { readFileSync } from "node:fs";
import { cellToLatLng, latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";
import { H3_RESOLUTION, VigilanceGrid } from "../src/vigilance/grid.js";
import { buildWidgetData, type WidgetData } from "../src/vigilance/widgetData.js";

const file = JSON.parse(
  readFileSync(new URL("../../mobile/targets/widget/marseille-widget.json", import.meta.url), "utf8"),
) as WidgetData;

/** Même recherche que ZoneLookup.swift : centre de cellule le plus proche. */
function nearest(lat: number, lng: number) {
  let best = -1;
  let bestD = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  file.cells.forEach(([la, ln], i) => {
    const d = Math.hypot(la / 1e5 - lat, (ln / 1e5 - lng) * k) * 111_195;
    if (d < bestD) [best, bestD] = [i, d];
  });
  return { index: best, distance: bestD };
}

describe("données du widget iPhone", () => {
  it("sont à jour (sinon : npm run export:widget -w @sheapherd/server)", () => {
    expect(file).toEqual(buildWidgetData(new VigilanceGrid()));
  });

  it("donnent les mêmes niveaux que la carte autour du Vieux-Port, de jour et de nuit", () => {
    const box = { south: 43.29, west: 5.36, north: 43.305, east: 5.39 };
    for (const night of [false, true]) {
      const { cells, resolution } = new VigilanceGrid().query(box, [], night);
      expect(resolution).toBe(H3_RESOLUTION);
      expect(cells.length).toBeGreaterThan(10);
      for (const c of cells) {
        const [lat, lng] = cellToLatLng(c.h3);
        expect(file.cells[nearest(lat, lng).index][night ? 4 : 3]).toBe(c.level);
      }
    }
  });

  it("retrouvent la bonne cellule avec le centre le plus proche", () => {
    const centers = new Map(file.cells.map(([la, ln], i) => [latLngToCell(la / 1e5, ln / 1e5, H3_RESOLUTION), i]));
    let seed = 42;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let total = 0;
    let wrong = 0;
    while (total < 3000) {
      const lat = 43.2 + rand() * 0.18;
      const lng = 5.3 + rand() * 0.2;
      const expected = centers.get(latLngToCell(lat, lng, H3_RESOLUTION));
      if (expected === undefined) continue;
      total++;
      const n = nearest(lat, lng);
      expect(n.distance).toBeLessThan(file.cellRadius);
      if (n.index !== expected) wrong++;
    }
    // Les cellules H3 sont presque exactement les zones « centre le plus proche » : écart de quelques mètres au bord.
    expect(wrong / total).toBeLessThan(0.02);
  });

  it("place le Vieux-Port dans une zone couverte, et Aix en dehors", () => {
    expect(nearest(43.2965, 5.377).distance).toBeLessThan(file.cellRadius);
    expect(nearest(43.5297, 5.4474).distance).toBeGreaterThan(file.cellRadius);
  });
});
