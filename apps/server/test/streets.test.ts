import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { VIGILANCE_UNKNOWN } from "@sheapherd/core";
import { StreetNetwork } from "../src/navigation/streets.js";
import type { VigilanceGrid } from "../src/vigilance/grid.js";

/** Écrit une colonne d'entiers à longueur variable. */
const u = (xs: number[]) => {
  const out: number[] = [];
  for (let x of xs) {
    while (x > 127) {
      out.push((x % 128) | 128);
      x = Math.floor(x / 128);
    }
    out.push(x);
  }
  return Buffer.from(out);
};
const z = (x: number) => (x < 0 ? -2 * x - 1 : 2 * x);

/** Une tuile d'un seul tronçon a → b (1e-5 degré) ; `ids` : numéros nationaux des deux sommets. */
function tile(a: [number, number], b: [number, number], ids: [number, number], flags: number, meters: number, name: string) {
  const columns = [
    u([2, 1, 2]),
    u([z(a[0]), z(a[1]), z(b[0] - a[0]), z(b[1] - a[1])]),
    u([0, ids[0], 1, ids[1]]),
    u([z(0), z(1)]),
    u([4, flags]),
    u([1]),
    u([meters * 10]),
    u([z(0)]),
    u([0]),
    u([0]),
    Buffer.from(JSON.stringify([[name], ["893968152b3ffff"]])),
  ];
  const sizes = Buffer.alloc(44);
  columns.forEach((c, i) => sizes.writeUInt32LE(c.length, 4 * i));
  return brotliCompressSync(Buffer.concat([sizes, ...columns]));
}

/** Deux rues bout à bout, dans deux tuiles voisines, qui partagent le sommet national 11. */
function network(flags = 2, grid: Partial<VigilanceGrid> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "rues-"));
  const west = tile([4330000, 539500], [4330000, 540000], [10, 11], flags, 405, "Rue de l'Ouest");
  const east = tile([4330000, 540000], [4330000, 540500], [11, 12], 2, 405, "Rue de l'Est");
  writeFileSync(join(dir, "rues.bin"), Buffer.concat([west, east]));
  const tiles = { "866_107": [0, west.length, 1], "866_108": [west.length, east.length, 1] };
  const classes = ["primary", "secondary", "tertiary", "pedestrian", "residential"];
  writeFileSync(join(dir, "rues.json"), JSON.stringify({ version: 1, attribution: "OSM", osmDate: "2026-12-21", zone: "le test", classes, tileDegrees: 0.05, tiles }));
  const none = { levels: () => new Map(), lampsAt: () => null, lightsOffAt: () => false, ...grid };
  return StreetNetwork.load(none as unknown as VigilanceGrid, [], dir)!;
}

const west = { lat: 43.3, lng: 5.396 };
const east = { lat: 43.3, lng: 5.404 };

describe("Réseau de rues par tuiles", () => {
  it("passe d'une tuile à l'autre", () => {
    const plan = network().plan(west, east, false);
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.routes[0].lengthMeters).toBeGreaterThan(640);
    expect(plan.routes[0].lengthMeters).toBeLessThan(655);
    expect(plan.routes[0].parts).toHaveLength(2);
    expect(plan.graph.edgeVigilanceDay[0]).toBe(VIGILANCE_UNKNOWN);
  });

  it("ne dit pas « éclairé » dans une commune qui éteint la nuit", () => {
    const lit = network(1).plan(west, { lat: 43.3, lng: 5.399 }, true);
    const off = network(1, { lightsOffAt: () => true }).plan(west, { lat: 43.3, lng: 5.399 }, true);
    if ("error" in lit || "error" in off) throw new Error("pas de trajet");
    expect(lit.routes[0].litShare).toBe(1);
    expect(off.routes[0].litShare).toBe(0);
    expect(off.routes[0].litUnknownShare).toBe(1);
  });

  it("ferme la nuit un passage fermé la nuit", () => {
    const closed = network(2 + 8);
    expect("routes" in closed.plan(west, east, false)).toBe(true);
    expect(closed.plan(west, east, true)).toEqual({ error: "depart_hors_zone" });
  });

  it("explique pourquoi il n'y a pas de trajet", () => {
    const n = network();
    expect(n.plan({ lat: 43.31, lng: 5.396 }, east, false)).toEqual({ error: "depart_hors_zone" });
    expect(n.plan(west, { lat: 43.31, lng: 5.404 }, false)).toEqual({ error: "arrivee_hors_zone" });
    expect(n.plan(west, { lat: 44, lng: 5.4 }, false)).toEqual({ error: "trop_loin" });
  });
});
