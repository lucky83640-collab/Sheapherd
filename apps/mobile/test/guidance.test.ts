import { describe, expect, it } from "vitest";
import type { LatLng, PlannedRoute, RouteStep } from "../src/api";
import {
  formatStepDistance,
  initialOffRoute,
  nextStep,
  profileOf,
  progressOn,
  retryDelay,
  routeIndexFor,
  updateOffRoute,
} from "../src/navigation/guidance";

/** Point à x mètres à l'est et y mètres au nord d'un repère à Marseille. */
const at = (x: number, y: number): LatLng => ({
  lat: 43.3 + y / 111_195,
  lng: 5.37 + x / (111_195 * Math.cos((43.3 * Math.PI) / 180)),
});

describe("progressOn", () => {
  // Aller de 300 m vers l'est, puis retour 20 m plus au nord.
  const loop = [at(0, 0), at(300, 0), at(300, 20), at(0, 20)];

  it("mesure la distance parcourue, restante et l'écart, même entre deux points éloignés du tracé", () => {
    const p = progressOn([at(0, 0), at(300, 0)], at(100, 12));
    expect(p.along).toBeCloseTo(100, 0);
    expect(p.offset).toBeCloseTo(12, 0);
    expect(p.remaining).toBeCloseTo(200, 0);
  });

  it("ne saute pas à une autre partie du tracé qui passe à côté", () => {
    // À x = 20 m, un peu plus près du retour que de l'aller.
    expect(progressOn(loop, at(20, 12), null).along).toBeGreaterThan(500);
    expect(progressOn(loop, at(20, 12), 10).along).toBeCloseTo(20, 0);
  });

  it("retrouve la bonne partie après un trou de GPS", () => {
    const wide = [at(0, 0), at(300, 0), at(300, 60), at(0, 60)];
    expect(progressOn(wide, at(100, 58), 0).along).toBeCloseTo(560, 0);
  });
});

describe("nextStep", () => {
  const step = (atMeters: number, instruction: string) => ({ atMeters, instruction }) as RouteStep;
  const steps = [step(0, "Pars"), step(100, "Droite"), step(180, "Gauche"), step(300, "Arrivée")];

  it("donne la prochaine indication et la garde juste après le carrefour", () => {
    expect(nextStep(steps, 0)?.step.instruction).toBe("Pars");
    expect(nextStep(steps, 20)).toEqual({ step: steps[1], inMeters: 80 });
    expect(nextStep(steps, 105)?.step.instruction).toBe("Droite");
    expect(nextStep(steps, 110)?.step.instruction).toBe("Gauche");
    expect(nextStep(steps, 320)?.step.instruction).toBe("Arrivée");
  });

  it("accepte un serveur plus ancien, sans étapes", () => {
    expect(nextStep(undefined, 0)).toBeNull();
  });

  it("arrondit la distance", () => {
    expect([8, 83, 1240].map(formatStepDistance)).toEqual(["Maintenant", "Dans 80 m", "Dans 1,2 km"]);
  });
});

describe("updateOffRoute", () => {
  const run = (offsets: number[], accuracy = 8, everyMs = 2000) =>
    offsets.reduce((s, offset, i) => updateOffRoute(s, { offset, accuracy, timestamp: (i + 1) * everyMs }), initialOffRoute);

  it("demande un nouveau trajet après plusieurs positions hors du tracé", () => {
    expect(run([5, 40, 50]).off).toBe(false);
    expect(run([5, 40, 50, 60]).off).toBe(true);
  });

  it("ignore un saut de GPS isolé", () => {
    expect(run([5, 60, 5, 70, 4, 65]).off).toBe(false);
  });

  it("ignore les positions trop imprécises et tolère une précision moyenne", () => {
    expect(run([5, 80, 80, 80, 80], 90).off).toBe(false);
    expect(run([5, 45, 45, 45, 45], 35).off).toBe(false);
  });

  it("ne compte pas les mises à jour de la boussole comme de nouvelles positions", () => {
    let s = run([5]);
    for (let i = 0; i < 10; i++) s = updateOffRoute(s, { offset: 50, accuracy: 8, timestamp: 9000 });
    expect(s.fixes).toBe(1);
  });

  it("laisse rejoindre un tracé qui commence loin, mais réagit si l'on s'en éloigne", () => {
    expect(run([80, 70, 60, 50, 40, 20]).off).toBe(false);
    expect(run([80, 100, 115, 130, 140]).off).toBe(true);
  });

  it("s'arrête quand on revient sur le tracé", () => {
    expect(run([5, 40, 50, 60, 10]).off).toBe(false);
  });
});

describe("profil gardé au recalcul", () => {
  const route = (...profiles: PlannedRoute["profiles"]) => ({ profile: profiles[0], profiles }) as PlannedRoute;

  it("garde le profil le plus sûr d'un tracé partagé", () => {
    expect(profileOf(route("rapide", "recommande"))).toBe("recommande");
    expect(profileOf(route("rapide", "equilibre"))).toBe("equilibre");
    expect(profileOf(route("rapide"))).toBe("rapide");
  });

  it("retrouve ce profil dans la nouvelle réponse", () => {
    expect(routeIndexFor([route("rapide"), route("equilibre", "recommande")], "recommande")).toBe(1);
    expect(routeIndexFor([route("rapide")], "recommande")).toBe(-1);
  });
});

it("espace les nouveaux essais jusqu'à 30 s", () => {
  expect([1, 2, 3, 4, 9].map(retryDelay)).toEqual([5000, 10_000, 20_000, 30_000, 30_000]);
});
