/** Point géographique (WGS84). */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Catégories d'incidents signalés. */
export type IncidentCategory =
  | "vol"
  | "agression"
  | "harcelement"
  | "pickpocket"
  | "eclairage_defaillant"
  | "autre";

/** Niveau de danger d'une zone, de 0 (sûr) à 4 (très dangereux). */
export type DangerLevel = 0 | 1 | 2 | 3 | 4;

export interface Incident {
  id: string;
  position: LatLng;
  category: IncidentCategory;
  /** Gravité de 1 à 5 donnée par la personne qui signale. */
  severity: 1 | 2 | 3 | 4 | 5;
  /** Date ISO 8601. */
  reportedAt: string;
  /** true quand l'incident est confirmé (plainte, modération, source officielle). */
  verified: boolean;
  /** Identifiant pseudonyme de la personne qui signale (pour compter les signalants distincts). */
  reporterId?: string;
}

/** Zone géographique (polygone) avec son niveau de danger calculé. */
export interface Zone {
  id: string;
  name: string;
  polygon: LatLng[];
  dangerLevel: DangerLevel;
  /** Score brut de 0 à 100 utilisé pour calculer dangerLevel. */
  score: number;
  incidentCount: number;
}

/** Tronçon de rue utilisé par le calcul d'itinéraire. */
export interface StreetSegment {
  id: string;
  from: string;
  to: string;
  lengthMeters: number;
  /** Fréquentation estimée, de 0 (désert) à 1 (très fréquenté). */
  footfall: number;
  /** Nombre de caméras de vidéoprotection connues sur le tronçon. */
  cameras: number;
  /** Éclairage public la nuit. */
  lit: boolean;
  /** Niveau de danger de la zone traversée. */
  dangerLevel: DangerLevel;
}

export interface StreetNode {
  id: string;
  position: LatLng;
}

export interface StreetGraph {
  nodes: StreetNode[];
  segments: StreetSegment[];
}

export interface RouteResult {
  nodeIds: string[];
  segmentIds: string[];
  lengthMeters: number;
  /** Coût pondéré par la sécurité (plus bas = mieux). */
  safetyCost: number;
  /** Score de sécurité de 0 à 100 (plus haut = plus sûr). */
  safetyScore: number;
}
