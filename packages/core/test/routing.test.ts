import { describe, expect, it } from "vitest";
import { safestRoute, segmentCost, type StreetGraph } from "../src/index.js";

// A ── rue courte, déserte, zone dangereuse ── D
// A ── rue fréquentée, caméras ── B ── C ── D (un peu plus longue)
const graph: StreetGraph = {
  nodes: ["A", "B", "C", "D"].map((id) => ({ id, position: { lat: 0, lng: 0 } })),
  segments: [
    { id: "raccourci", from: "A", to: "D", lengthMeters: 400, footfall: 0.05, cameras: 0, lit: false, dangerLevel: 3 },
    { id: "ab", from: "A", to: "B", lengthMeters: 200, footfall: 0.9, cameras: 3, lit: true, dangerLevel: 0 },
    { id: "bc", from: "B", to: "C", lengthMeters: 200, footfall: 0.8, cameras: 2, lit: true, dangerLevel: 0 },
    { id: "cd", from: "C", to: "D", lengthMeters: 200, footfall: 0.7, cameras: 1, lit: true, dangerLevel: 1 },
  ],
};

describe("safestRoute", () => {
  it("préfère les rues fréquentées et filmées au raccourci dangereux", () => {
    const route = safestRoute(graph, "A", "D", { night: true });
    expect(route?.segmentIds).toEqual(["ab", "bc", "cd"]);
    expect(route?.lengthMeters).toBe(600);
    expect(route!.safetyScore).toBeGreaterThan(80);
  });

  it("fonctionne dans les deux sens", () => {
    expect(safestRoute(graph, "D", "A")?.nodeIds).toEqual(["D", "C", "B", "A"]);
  });

  it("renvoie null pour un nœud inconnu", () => {
    expect(safestRoute(graph, "A", "Z")).toBeNull();
  });

  it("une rue dangereuse coûte plus cher qu'une rue sûre de même longueur", () => {
    const safe = segmentCost(graph.segments[1]);
    const unsafe = segmentCost({ ...graph.segments[1], dangerLevel: 4, footfall: 0, cameras: 0 });
    expect(unsafe).toBeGreaterThan(safe);
  });
});
