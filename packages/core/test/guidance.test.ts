import { describe, expect, it } from "vitest";
import { buildSteps, turnAngle, type GuidancePart, type LatLng } from "../src/index.js";

/** Point à x mètres à l'est et y mètres au nord d'un repère à Marseille. */
const at = (x: number, y: number): LatLng => ({
  lat: 43.3 + y / 111_195,
  lng: 5.37 + x / (111_195 * Math.cos((43.3 * Math.PI) / 180)),
});
const part = (name: string | null, points: [number, number][], choiceAtStart = true): GuidancePart => ({
  name,
  geometry: points.map(([x, y]) => at(x, y)),
  choiceAtStart,
});
const summary = (parts: GuidancePart[]) => buildSteps(parts).map((s) => `${s.atMeters} ${s.instruction}`);

describe("buildSteps", () => {
  it("annonce les virages à droite et à gauche avec le nom de la rue", () => {
    expect(
      summary([
        part("La Canebière", [[0, 0], [0, 100]]),
        part("Rue Paradis", [[0, 100], [80, 100]]),
        part("Cours Julien", [[80, 100], [80, 200]]),
      ]),
    ).toEqual([
      "0 Pars par La Canebière",
      "100 Tourne à droite rue Paradis",
      "180 Tourne à gauche cours Julien",
      "280 Tu arrives à destination",
    ]);
  });

  it("met « sur » devant un nom qui ne commence pas par un type de rue", () => {
    const steps = summary([part("Rue Paradis", [[0, 0], [100, 0]]), part("La Canebière", [[100, 0], [100, -90]])]);
    expect(steps[1]).toBe("100 Tourne à droite sur La Canebière");
  });

  it("se tait tout droit dans la même rue, même découpée, et annonce un changement de nom", () => {
    expect(
      summary([
        part("Rue de Rome", [[0, 0], [0, 50]]),
        part("Rue de Rome", [[0, 50], [2, 120]]),
        part("Place de Rome", [[2, 120], [4, 200]]),
      ]),
    ).toEqual(["0 Pars par rue de Rome", "120 Continue tout droit place de Rome", "200 Tu arrives à destination"]);
  });

  it("absorbe un passage piéton sans nom : un seul virage, à l'entrée du passage", () => {
    expect(
      summary([
        part("Rue de Rome", [[0, 0], [0, 100]]),
        part(null, [[0, 100], [12, 100]]),
        part("Rue Armény", [[12, 100], [90, 100]]),
      ]),
    ).toEqual(["0 Pars par rue de Rome", "100 Tourne à droite rue Armény", "190 Tu arrives à destination"]);
  });

  it("ignore un changement de trottoir dans la même rue", () => {
    const steps = summary([
      part("Rue de Rome", [[0, 0], [0, 100]]),
      part(null, [[0, 100], [10, 100]]),
      part("Rue de Rome", [[10, 100], [10, 220]]),
    ]);
    expect(steps).toEqual(["0 Pars par rue de Rome", "230 Tu arrives à destination"]);
  });

  it("annonce un virage entre deux voies sans nom, avec la prochaine rue connue", () => {
    const steps = summary([
      part(null, [[0, 0], [0, 80]]),
      part(null, [[0, 80], [-80, 80]]),
      part("Rue Sainte", [[-80, 80], [-200, 80]]),
    ]);
    expect(steps[0]).toBe("0 Pars vers rue Sainte");
    expect(steps[1]).toBe("80 Tourne à gauche vers rue Sainte");
    expect(steps[2]).toBe("160 Continue tout droit rue Sainte");
  });

  it("ne dit rien quand la rue tourne sans autre choix", () => {
    const steps = summary([
      part("Chemin du Vallon", [[0, 0], [0, 80]]),
      part("Chemin du Vallon", [[0, 80], [80, 80]], false),
    ]);
    expect(steps).toHaveLength(2);
  });

  it("supporte un trajet de longueur nulle", () => {
    expect(buildSteps([part("Rue Sainte", [[0, 0], [0, 0]])]).at(-1)?.type).toBe("arrivee");
  });
});

describe("turnAngle", () => {
  it("est positif à droite et négatif à gauche, y compris au passage du nord", () => {
    expect(turnAngle(350, 80)).toBe(90);
    expect(turnAngle(10, 280)).toBe(-90);
  });
});
