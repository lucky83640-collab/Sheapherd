import type { LatLng } from "./api";

/**
 * Recherche d'adresses avec le service de géocodage de l'IGN (Géoplateforme), qui a repris l'API de la
 * Base Adresse Nationale. Gratuit, sans clé, données sous Licence Ouverte.
 * Doc : https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
 */
const GEOCODER = "https://data.geopf.fr/geocodage/search";

export interface Place {
  id: string;
  label: string;
  context: string;
  position: LatLng;
}

interface GeoJsonResponse {
  features: {
    properties: { id?: string; label: string; context?: string; city?: string };
    geometry: { coordinates: [number, number] };
  }[];
}

/** Adresses et lieux correspondant au texte, triés par proximité de `near`. */
export async function searchPlaces(query: string, near?: LatLng, signal?: AbortSignal): Promise<Place[]> {
  if (query.trim().length < 3) return [];
  const params = new URLSearchParams({ q: query, limit: "6", autocomplete: "1" });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
  }
  const res = await fetch(`${GEOCODER}?${params}`, { signal });
  if (!res.ok) throw new Error("Recherche d'adresse indisponible");
  const data = (await res.json()) as GeoJsonResponse;
  return data.features.map((f, i) => ({
    id: f.properties.id ?? `${i}`,
    label: f.properties.label,
    context: f.properties.context ?? f.properties.city ?? "",
    position: { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] },
  }));
}
