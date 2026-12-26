import { distanceMeters } from "./geo.js";
import type { LatLng } from "./types.js";

/**
 * Indications de rue (« tourne à droite rue Paradis ») d'un trajet à pied.
 *
 * OpenStreetMap découpe les rues en petits morceaux et dessine à part les passages piétons et les trottoirs,
 * souvent sans nom. On regroupe donc le trajet par rue, on absorbe les petits raccords, puis on mesure
 * l'angle sur une dizaine de mètres de part et d'autre du carrefour plutôt qu'au sommet exact.
 */

export type StepType =
  | "depart"
  | "tout_droit"
  | "legerement_droite"
  | "droite"
  | "franchement_droite"
  | "demi_tour"
  | "franchement_gauche"
  | "gauche"
  | "legerement_gauche"
  | "arrivee";

export interface RouteStep {
  type: StepType;
  /** Rue à prendre, ou null si la voie n'a pas de nom dans OpenStreetMap. */
  name: string | null;
  /** Phrase prête à afficher. */
  instruction: string;
  /** Distance depuis le début du trajet, en mètres. */
  atMeters: number;
  position: LatLng;
}

/** Morceau de trajet sur un seul tronçon, géométrie dans le sens de la marche. */
export interface GuidancePart {
  name: string | null;
  geometry: LatLng[];
  /** true si d'autres rues partent du carrefour situé au début du morceau. */
  choiceAtStart: boolean;
}

/** Un raccord sans nom plus court que cela (passage piéton, bout de trottoir) n'a pas d'indication propre. */
const UNNAMED_CONNECTOR_M = 30;
/** Une rue nommée traversée sur moins que cela n'est pas annoncée. */
const NAMED_CONNECTOR_M = 12;
/** Longueur sur laquelle on mesure la direction avant et après un carrefour. */
const BEARING_M = 18;
/** Décalage qui ignore les petits décrochements (changement de trottoir) au sein d'une même rue. */
const JOG_M = 12;
/** En dessous, on considère que l'on continue tout droit. */
const STRAIGHT_DEG = 30;
/** Angle à partir duquel un virage dans la même rue mérite une indication. */
const SAME_STREET_DEG = 50;

interface Leg {
  name: string | null;
  start: number;
  end: number;
}

export function buildSteps(parts: GuidancePart[]): RouteStep[] {
  if (parts.length === 0) return [];
  const line = new Line(parts);
  const starts: number[] = [];
  let at = 0;
  for (const p of parts) {
    starts.push(at);
    at += lengthOf(p.geometry);
  }
  const total = at;

  // 1. Regroupe les morceaux consécutifs d'une même rue.
  const raw: Leg[] = [];
  parts.forEach((p, i) => {
    const end = starts[i + 1] ?? total;
    const last = raw.at(-1);
    if (last && last.name === p.name) last.end = end;
    else raw.push({ name: p.name, start: starts[i], end });
  });

  // 2. Absorbe les raccords : le virage se mesure alors de l'entrée à la sortie du raccord.
  const isConnector = (l: Leg) => l.end - l.start < (l.name ? NAMED_CONNECTOR_M : UNNAMED_CONNECTOR_M);
  const kept = raw.filter((l) => !isConnector(l));
  if (kept.length === 0) kept.push(raw.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a)));
  const legs: Leg[] = [];
  for (const l of kept) {
    const last = legs.at(-1);
    if (last && last.name === l.name) last.end = l.end;
    else legs.push({ ...l });
  }

  const steps: RouteStep[] = [];
  const add = (type: StepType, name: string | null, meters: number, towards: string | null = null) =>
    steps.push({ type, name, instruction: instructionFor(type, name, towards), atMeters: Math.round(meters), position: line.at(meters) });
  /** Prochaine rue nommée après la portion i, pour situer une voie sans nom. */
  const nextName = (i: number) => legs.slice(i + 1).find((l) => l.name)?.name ?? null;

  add("depart", legs[0].name, 0, nextName(0));
  let announced = legs[0].name;
  legs.forEach((leg, i) => {
    if (i > 0) {
      const from = legs[i - 1].end;
      const type = turnType(line.bearing(from - BEARING_M, from), line.bearing(leg.start, leg.start + BEARING_M));
      // Tout droit : on n'annonce que l'arrivée dans une nouvelle rue nommée.
      if (type !== "tout_droit" || (leg.name && leg.name !== announced)) {
        add(type, leg.name, from, nextName(i));
      }
      if (leg.name) announced = leg.name;
    }
    // 3. Virages au sein d'une même rue (ou d'une suite de voies sans nom), là où l'on a le choix.
    parts.forEach((p, k) => {
      const m = starts[k];
      if (!p.choiceAtStart || m <= leg.start + JOG_M || m >= leg.end - JOG_M) return;
      const before = line.bearing(m - JOG_M - BEARING_M, m - JOG_M / 2);
      const after = line.bearing(m + JOG_M, m + JOG_M + BEARING_M);
      const angle = Math.abs(turnAngle(before, after));
      if (angle < SAME_STREET_DEG) return;
      const last = steps.at(-1)!;
      // Un même virage arrondi peut toucher plusieurs carrefours : une seule indication.
      if (last.type !== "depart" && m - last.atMeters < BEARING_M + JOG_M) return;
      add(turnType(before, after), leg.name, m, nextName(i));
    });
  });
  steps.push({ type: "arrivee", name: null, instruction: "Tu arrives à destination", atMeters: Math.round(total), position: line.at(total) });
  return steps;
}

/** Angle signé en degrés entre deux caps : positif à droite, négatif à gauche. */
export function turnAngle(before: number, after: number): number {
  return ((((after - before) % 360) + 540) % 360) - 180;
}

function turnType(before: number, after: number): StepType {
  const a = turnAngle(before, after);
  const abs = Math.abs(a);
  if (abs < STRAIGHT_DEG) return "tout_droit";
  if (abs > 160) return "demi_tour";
  const right = a > 0;
  if (abs < 55) return right ? "legerement_droite" : "legerement_gauche";
  if (abs <= 125) return right ? "droite" : "gauche";
  return right ? "franchement_droite" : "franchement_gauche";
}

const VERBS: Record<Exclude<StepType, "arrivee">, string> = {
  depart: "Pars",
  tout_droit: "Continue tout droit",
  legerement_droite: "Prends légèrement à droite",
  droite: "Tourne à droite",
  franchement_droite: "Tourne franchement à droite",
  demi_tour: "Fais demi-tour",
  franchement_gauche: "Tourne franchement à gauche",
  gauche: "Tourne à gauche",
  legerement_gauche: "Prends légèrement à gauche",
};

function instructionFor(type: StepType, name: string | null, towards: string | null): string {
  if (type === "arrivee") return "Tu arrives à destination";
  const verb = VERBS[type];
  if (name) return `${verb} ${type === "depart" ? `par ${streetInSentence(name, false)}` : streetInSentence(name, true)}`;
  if (towards) return `${verb} vers ${streetInSentence(towards, false)}`;
  return type === "depart" ? "Suis le trajet sur la carte" : verb;
}

/** Types de voie qui s'écrivent sans article ni préposition : « à droite rue Paradis ». */
const STREET_TYPES =
  /^(rue|avenue|boulevard|place|placette|cours|quai|chemin|traverse|impasse|allées?|montée|passage|square|promenade|route|ruelle|esplanade|corniche|rond-point|sentier|escaliers?|pont|parvis|voie|villa|cité|carrefour|faubourg|descente|rampe|galerie|mail|venelle|résidence|lotissement|tunnel|passerelle|jardin|parc|calade|cour|cale|digue|berge|côte|draille)\b/i;

function streetInSentence(name: string, afterVerb: boolean): string {
  if (STREET_TYPES.test(name)) return name.replace(STREET_TYPES, (type) => type.toLowerCase());
  return afterVerb ? `sur ${name}` : name;
}

function lengthOf(geometry: LatLng[]): number {
  let sum = 0;
  for (let i = 1; i < geometry.length; i++) sum += distanceMeters(geometry[i - 1], geometry[i]);
  return sum;
}

/** Tracé complet, consultable par distance depuis le départ. */
class Line {
  private points: LatLng[] = [];
  private cumulative: number[] = [];

  constructor(parts: GuidancePart[]) {
    for (const part of parts) {
      for (const p of part.geometry) {
        const last = this.points.at(-1);
        const d = last ? distanceMeters(last, p) : 0;
        if (last && d === 0) continue;
        this.cumulative.push((this.cumulative.at(-1) ?? 0) + d);
        this.points.push(p);
      }
    }
  }

  at(meters: number): LatLng {
    const total = this.cumulative.at(-1)!;
    const m = Math.min(total, Math.max(0, meters));
    let i = 1;
    while (i < this.points.length - 1 && this.cumulative[i] < m) i++;
    if (this.points.length === 1) return this.points[0];
    const a = this.points[i - 1];
    const b = this.points[i];
    const t = (m - this.cumulative[i - 1]) / (this.cumulative[i] - this.cumulative[i - 1]);
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }

  /** Cap en degrés (0 = nord, 90 = est) entre deux distances du tracé. */
  bearing(from: number, to: number): number {
    const a = this.at(from);
    const b = this.at(to);
    const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
    return ((Math.atan2(dx, b.lat - a.lat) * 180) / Math.PI + 360) % 360;
  }
}
