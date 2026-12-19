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

export interface Zone {
  id: string;
  name: string;
  polygon: LatLng[];
  dangerLevel: 0 | 1 | 2 | 3 | 4;
  score: number;
  incidentCount: number;
  label: string;
}

export interface Route {
  segmentIds: string[];
  lengthMeters: number;
  safetyScore: number;
  positions: LatLng[];
}

export interface VigilanceCell {
  h3: string;
  polygon: LatLng[];
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  value: number;
  area: string | null;
  quartier: string | null;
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
  sources: VigilanceSource[];
  cells: VigilanceCell[];
}

export type RouteProfile = "rapide" | "equilibre" | "recommande";

export interface PlannedRoute {
  profile: RouteProfile;
  profiles: RouteProfile[];
  label: string;
  lengthMeters: number;
  durationMinutes: number;
  positions: LatLng[];
  litShare: number;
  mainStreetShare: number;
  cameras: number;
  safetyScore: number;
  worst: { name: string | null; lengthMeters: number; reasons: string[]; positions: LatLng[] } | null;
  reasons: string[];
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

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === "string" ? body.error : `Erreur ${res.status} sur ${path}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  zones: () => call<Zone[]>("/zones"),
  vigilance: (b: BBox, night: boolean) =>
    call<VigilanceResponse>(
      `/vigilance?south=${b.south}&west=${b.west}&north=${b.north}&east=${b.east}&night=${night}`,
    ),
  route: (from: string, to: string, night: boolean) =>
    call<Route>(`/route?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&night=${night}`),
  itineraries: (from: LatLng, to: LatLng, night: boolean) =>
    call<ItinerariesResponse>(
      `/itineraires?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}&night=${night}`,
    ),
  report: (body: { position: LatLng; category: string; severity: number }) =>
    call("/incidents", { method: "POST", body: JSON.stringify(body) }),
  sos: (userId: string) => call<{ id: string; status: string }>("/alerts", { method: "POST", body: JSON.stringify({ userId }) }),
  plans: () => call<Plan[]>("/plans"),
};
