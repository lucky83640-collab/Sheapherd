import { describe, expect, it } from "vitest";
import { buildAdjacency, planRoutes, type NavGraph } from "../src/index.js";

/**
 * Deux chemins de A (0) à D (3) :
 * - direct par B (1) : 400 m dans une ruelle sombre et déserte ;
 * - par C (2) : 440 m sur un boulevard éclairé et fréquenté.
 */
function graph(): NavGraph {
  const nodeLat = new Float64Array([43.3, 43.3018, 43.299, 43.3036]);
  const nodeLng = new Float64Array([5.37, 5.37, 5.3715, 5.37]);
  const edgeFrom = new Int32Array([0, 1, 0, 2]);
  const edgeTo = new Int32Array([1, 3, 2, 3]);
  const { adjOffset, adjEdge } = buildAdjacency(4, edgeFrom, edgeTo);
  const geom = (a: number, b: number) => [
    { lat: nodeLat[a], lng: nodeLng[a] },
    { lat: nodeLat[b], lng: nodeLng[b] },
  ];
  return {
    nodeLat,
    nodeLng,
    edgeFrom,
    edgeTo,
    edgeLength: new Float32Array([200, 200, 220, 220]),
    edgeFootfall: new Float32Array([0.1, 0.1, 0.85, 0.85]),
    edgeLit: new Uint8Array([0, 0, 1, 1]),
    edgeCameras: new Uint8Array([0, 0, 1, 1]),
    edgeCameraIds: [[], [], [7], [7]],
    edgeVigilanceDay: new Uint8Array([1, 1, 1, 1]),
    edgeVigilanceNight: new Uint8Array([2, 2, 1, 1]),
    edgeMainStreet: new Uint8Array([0, 0, 1, 1]),
    edgeName: new Int32Array([0, 0, 1, 1]),
    names: ["Traverse sombre", "Boulevard éclairé"],
    edgeGeometry: [geom(0, 1), geom(1, 3), geom(0, 2), geom(2, 3)],
    adjOffset,
    adjEdge,
  };
}

const A = { lat: 43.3, lng: 5.37 };
const D = { lat: 43.3036, lng: 5.37 };

describe("planRoutes", () => {
  it("propose le plus court et, la nuit, un détour éclairé et fréquenté", () => {
    const routes = planRoutes(graph(), A, D, true);
    expect(routes.map((r) => r.profiles)).toEqual([["rapide"], ["equilibre", "recommande"]]);
    expect(routes[1].label).toBe("Équilibré · recommandé");
    const [fast, safe] = routes;
    expect(fast.lengthMeters).toBe(400);
    expect(fast.litShare).toBe(0);
    expect(fast.worst?.reasons).toContain("peu éclairé");
    expect(safe.lengthMeters).toBe(440);
    expect(safe.litShare).toBe(1);
    expect(safe.safetyScore).toBeGreaterThan(fast.safetyScore);
    expect(safe.reasons[0]).toMatch(/de plus que le plus rapide \(\+40 m\)/);
    // La même caméra le long de deux tronçons ne compte qu'une fois.
    expect(safe.cameras).toBe(1);
  });

  it("donne un tracé continu du départ à l'arrivée", () => {
    const [route] = planRoutes(graph(), A, D, false);
    expect(route.positions[0]).toEqual(A);
    expect(route.positions.at(-1)).toEqual(D);
  });

  it("part du milieu de la rue où l'on est, sans revenir au carrefour", () => {
    // À mi-chemin du premier tronçon de la ruelle (0 → 1), vers D.
    const [fast] = planRoutes(graph(), { lat: 43.3009, lng: 5.37001 }, D, false);
    expect(fast.lengthMeters).toBe(300);
    expect(fast.positions[0].lat).toBeCloseTo(43.3009, 5);
    expect(fast.steps[0].instruction).toBe("Pars par traverse sombre");
  });

  it("relie deux points de la même rue, dans les deux sens", () => {
    const low = { lat: 43.30045, lng: 5.37 };
    const high = { lat: 43.30135, lng: 5.37 };
    const [up] = planRoutes(graph(), low, high, false);
    const [down] = planRoutes(graph(), high, low, false);
    expect(up.lengthMeters).toBe(100);
    expect(down.lengthMeters).toBe(100);
    expect(up.positions[0].lat).toBeLessThan(up.positions.at(-1)!.lat);
    expect(down.positions[0].lat).toBeGreaterThan(down.positions.at(-1)!.lat);
  });

  it("gère un départ égal à l'arrivée", () => {
    const [route] = planRoutes(graph(), A, A, false);
    expect(route.lengthMeters).toBe(0);
  });

  it("donne les indications du trajet recommandé", () => {
    const safe = planRoutes(graph(), A, D, true).at(-1)!;
    expect(safe.steps[0].instruction).toBe("Pars par boulevard éclairé");
    expect(safe.steps.at(-1)!.type).toBe("arrivee");
  });
});
