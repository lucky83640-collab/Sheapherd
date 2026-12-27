import { describe, expect, it } from "vitest";
import { EDGE_CLOSED_AT_NIGHT, EDGE_FAST_ROAD, LIT_UNKNOWN, buildAdjacency, planRoutes, type NavGraph } from "../src/index.js";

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
  return {
    nodeLat,
    nodeLng,
    edgeFrom,
    edgeTo,
    edgeLength: new Float32Array([200, 200, 220, 220]),
    edgeFootfall: new Float32Array([0.1, 0.1, 0.85, 0.85]),
    edgeLit: new Uint8Array([0, 0, 1, 1]),
    edgeCameras: new Uint8Array([0, 0, 1, 1]),
    edgeCameraIds: new Map([[2, [7]], [3, [7]]]),
    edgeVigilanceDay: new Uint8Array([1, 1, 1, 1]),
    edgeVigilanceNight: new Uint8Array([2, 2, 1, 1]),
    edgeMainStreet: new Uint8Array([0, 0, 1, 1]),
    edgeName: new Int32Array([0, 0, 1, 1]),
    names: ["Traverse sombre", "Boulevard éclairé"],
    geomCoords: new Int32Array(0),
    geomOffset: new Int32Array(5),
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

  it("préfère, la nuit seulement, la rue aux lampadaires serrés à type de rue et caméras égaux", () => {
    // La ruelle directe devient une rue éclairée comme l'autre, avec des lampadaires espacés (1) face à serrés (7).
    const g: NavGraph = {
      ...graph(),
      edgeFootfall: new Float32Array(4).fill(0.5),
      edgeLit: new Uint8Array(4).fill(1),
      edgeCameras: new Uint8Array(4),
      edgeCameraIds: new Map(),
      edgeVigilanceNight: new Uint8Array(4).fill(1),
      edgeFlags: new Uint8Array([1 << 5, 1 << 5, 7 << 5, 7 << 5]),
    };
    expect(planRoutes(g, A, D, true).at(-1)).toMatchObject({ lengthMeters: 440, profile: "equilibre" });
    expect(planRoutes(g, A, D, false).map((r) => r.lengthMeters)).toEqual([400]);
  });

  it("préfère la rue filmée, de jour comme de nuit", () => {
    const g: NavGraph = {
      ...graph(),
      edgeFootfall: new Float32Array(4).fill(0.5),
      edgeLit: new Uint8Array(4).fill(1),
      edgeCameras: new Uint8Array([0, 0, 3, 3]),
      edgeVigilanceNight: new Uint8Array(4).fill(1),
    };
    for (const night of [true, false]) expect(planRoutes(g, A, D, night).at(-1)!.lengthMeters).toBe(440);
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

  it("n'affirme pas qu'une rue est éclairée quand on ne le sait pas", () => {
    const g = graph();
    g.edgeLit.fill(LIT_UNKNOWN);
    const [route] = planRoutes(g, A, D, true);
    expect(route.litShare).toBe(0);
    expect(route.litUnknownShare).toBe(1);
    expect(route.reasons).toContain("Éclairage non renseigné sur 100 % du trajet");
    expect(route.reasons.join()).not.toMatch(/trajet éclairé/);
  });

  it("n'emprunte pas la nuit un passage fermé la nuit", () => {
    const g = graph();
    g.edgeFlags = new Uint8Array([EDGE_CLOSED_AT_NIGHT, 0, 0, 0]);
    expect(planRoutes(g, A, D, false)[0].lengthMeters).toBe(400);
    expect(planRoutes(g, A, D, true)[0].lengthMeters).toBe(440);
  });

  it("évite et signale une route rapide sans trottoir", () => {
    const g = graph();
    g.edgeFlags = new Uint8Array([EDGE_FAST_ROAD, EDGE_FAST_ROAD, 0, 0]);
    const [fast, safe] = planRoutes(g, A, D, false);
    expect(fast.fastRoadMeters).toBe(400);
    expect(fast.worst?.reasons).toContain("route rapide sans trottoir");
    expect(safe.fastRoadMeters).toBe(0);
  });
});
