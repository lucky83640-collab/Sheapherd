import Constants from "expo-constants";

/**
 * Adresse de l'API.
 * - En développement (Expo Go), on réutilise l'adresse IP de l'ordinateur qui fait tourner Expo :
 *   le téléphone ne peut pas joindre « localhost », qui désigne le téléphone lui-même.
 * - Sinon, `extra.apiUrl` dans app.json.
 */
function resolveApiUrl(): string {
  const configured = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl;
  const devHost = Constants.expoConfig?.hostUri?.split(":")[0];
  const isLocal = !configured || /localhost|127\.0\.0\.1/.test(configured);
  if (__DEV__ && devHost && isLocal) return `http://${devHost}:4000`;
  return configured ?? "http://localhost:4000";
}

const API_URL = resolveApiUrl();

export interface LatLng {
  lat: number;
  lng: number;
}

/** Découpage de la carte selon le zoom, du plus près au plus loin. */
export type ViewKind = "cellule" | "secteur" | "commune" | "intercommunalite" | "departement";

/** Ville qui contient des zones élevées, signalée dans les vues larges. */
export interface HotSpot {
  name: string;
  position: LatLng;
  level: 3 | 4;
  label: string;
}

export interface VigilanceCell {
  h3: string;
  polygon: LatLng[];
  /** null : pas de données officielles publiées pour cette commune. */
  level: 0 | 1 | 2 | 3 | 4 | null;
  label: string;
  value: number | null;
  area: string | null;
  quartier: string | null;
  /** Vues larges : part de l'activité (%) en zone élevée ou très élevée. */
  highShare: number | null;
  factors: { label: string; effect: number }[];
}

export interface VigilanceSource {
  label: string;
  url?: string;
  demo: boolean;
}

export interface VigilanceResponse {
  city: string;
  night: boolean;
  demo: boolean;
  truncated: boolean;
  kind: ViewKind;
  hotSpots: HotSpot[];
  /** Titre de la légende hors de France, sinon null. Absent des serveurs plus anciens. */
  legend?: string | null;
  sources: VigilanceSource[];
  cells: VigilanceCell[];
}

export type RouteProfile = "rapide" | "equilibre" | "recommande";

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

/** Indication de rue, calculée par le serveur (packages/core/src/guidance.ts). */
export interface RouteStep {
  type: StepType;
  name: string | null;
  instruction: string;
  atMeters: number;
  position: LatLng;
}

export interface PlannedRoute {
  profile: RouteProfile;
  profiles: RouteProfile[];
  label: string;
  lengthMeters: number;
  durationMinutes: number;
  positions: LatLng[];
  litShare: number;
  /** Part du trajet dont l'éclairage n'est pas renseigné : à dire, plutôt que « non éclairé ». */
  litUnknownShare: number;
  fastRoadMeters: number;
  mainStreetShare: number;
  cameras: number;
  /** Lampadaires et caméras connus à moins de 30 m du trajet. Absents si le serveur est plus ancien que l'app. */
  lampPositions?: LatLng[];
  cameraPositions?: LatLng[];
  safetyScore: number;
  worst: { name: string | null; lengthMeters: number; reasons: string[]; positions: LatLng[] } | null;
  reasons: string[];
  /** Absent si le serveur est plus ancien que l'app. */
  steps?: RouteStep[];
}

export interface ItinerariesResponse {
  night: boolean;
  attribution: string;
  routes: PlannedRoute[];
}

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface Plan {
  id: string;
  name: string;
  priceCentsPerMonth: number;
  features: string[];
}

/** Pas de réseau, serveur éteint, trop lent ou en panne : un nouvel essai peut réussir. */
export class ServerUnreachableError extends Error {
  constructor() {
    super("Serveur injoignable. Vérifie ta connexion.");
    this.name = "ServerUnreachableError";
  }
}

/** Sans limite, iOS attend une minute avant de signaler un serveur muet. */
const TIMEOUT_MS = 10_000;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    return await request<T>(path, { ...init, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  }).catch(() => {
    throw new ServerUnreachableError();
  });
  if (res.status >= 500) throw new ServerUnreachableError();
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === "string" ? body.error : `Erreur ${res.status} sur ${path}`);
  }
  // Coupure pendant la lecture de la réponse, ou page d'un portail Wi-Fi à la place du serveur.
  return (res.json() as Promise<T>).catch(() => {
    throw new ServerUnreachableError();
  });
}

export const api = {
  vigilance: (b: BBox, night: boolean) =>
    call<VigilanceResponse>(
      `/vigilance?south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}&night=${night}`,
    ),
  itineraries: (from: LatLng, to: LatLng, night: boolean) =>
    call<ItinerariesResponse>(
      `/itineraires?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}&night=${night}`,
    ),
  report: (body: { position: LatLng; category: string; severity: number }) =>
    call("/incidents", { method: "POST", body: JSON.stringify(body) }),
  plans: () => call<Plan[]>("/plans"),
};
