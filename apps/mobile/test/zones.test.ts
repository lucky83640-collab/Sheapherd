import { describe, expect, it } from "vitest";
import type { HotSpot, VigilanceCell } from "../src/api";
import { boundsToLoad, centroid, fade, pickLabels } from "../src/zones";

const view = { latitude: 46.5, longitude: 2.5, latitudeDelta: 10, longitudeDelta: 5 };
const screen = { width: 390, height: 844 };
const hot = (name: string, lat: number, lng: number): HotSpot => ({ name, position: { lat, lng }, level: 4, label: "Vigilance très élevée" });
const square = (id: string, name: string, lat: number, lng: number, s = 0.5): VigilanceCell => ({
  h3: id, area: name, quartier: null, level: 1, label: "", value: null, factors: [], highShare: 0,
  polygon: [[-s, -s], [s, -s], [s, s], [-s, s]].map(([a, b]) => ({ lat: lat + a, lng: lng + b })),
});

describe("carte des zones selon le zoom", () => {
  it("charge une marge autour de l'écran, à toutes les échelles", () => {
    const far = boundsToLoad(view);
    expect(far.north).toBeCloseTo(46.5 + 7);
    const near = boundsToLoad({ ...view, latitudeDelta: 0.004, longitudeDelta: 0.002 });
    expect(near.north - 46.5).toBeCloseTo(0.0047);
  });

  it("place le nom au centre de la forme", () => {
    const c = centroid(square("a", "A", 45, 3).polygon);
    expect(c.lat).toBeCloseTo(45);
    expect(c.lng).toBeCloseTo(3);
  });

  it("écrit d'abord les villes signalées et évite les chevauchements", () => {
    const labels = pickLabels("departement", [square("d-1-0", "Rhône", 45.8, 4.7), square("d-2-0", "Creuse", 46, 2)], [hot("Lyon", 45.76, 4.84), hot("Villeurbanne", 45.77, 4.88)], view, screen);
    expect(labels.map((l) => l.text)).toEqual(["Lyon", "Creuse"]);
  });

  it("n'écrit que les villes signalées hors de la vue par département, et rien hors écran", () => {
    const labels = pickLabels("commune", [square("c-1-0", "Aubagne", 46, 2)], [hot("Tours", 47, 1), hot("Nice", 43.7, 7.27)], view, screen);
    expect(labels.map((l) => l.text)).toEqual(["Tours"]);
  });

  it("renforce une couleur sans la rendre opaque", () => {
    expect(fade("rgba(1, 2, 3, 0.20)", 1.5)).toBe("rgba(1, 2, 3, 0.30)");
    expect(fade("rgba(1, 2, 3, 0.6)", 2)).toBe("rgba(1, 2, 3, 0.75)");
  });
});
