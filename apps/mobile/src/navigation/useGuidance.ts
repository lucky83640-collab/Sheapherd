import { useEffect, useMemo, useRef, useState } from "react";
import { ServerUnreachableError, api, type ItinerariesResponse, type LatLng, type PlannedRoute, type RouteProfile } from "../api";
import type { UserPosition } from "../location/useUserLocation";
import { initialOffRoute, nextStep, progressOn, retryDelay, routeIndexFor, updateOffRoute } from "./guidance";

/**
 * - on_route : sur le trajet ;
 * - rerouting : trajet quitté, nouveau calcul en cours ;
 * - offline : trajet quitté et serveur injoignable, nouvel essai automatique ;
 * - no_route : trajet quitté, mais aucun trajet possible depuis ici.
 */
export type GuidanceStatus = "on_route" | "rerouting" | "offline" | "no_route";

/** Pause après une réponse « aucun trajet », le temps que la personne se déplace. */
const NO_ROUTE_DELAY_MS = 15_000;

/**
 * Suit la progression sur le trajet choisi et demande un nouveau trajet, avec le même profil,
 * quand la personne s'en écarte. L'ancien trajet reste affiché tant que le nouveau n'est pas arrivé.
 */
export function useGuidance({
  route,
  position,
  destination,
  profile,
  night,
  onReroute,
}: {
  /** Trajet suivi, ou null hors navigation. */
  route: PlannedRoute | null;
  position: UserPosition | null;
  destination: LatLng | null;
  profile: RouteProfile;
  night: boolean;
  onReroute: (response: ItinerariesResponse, index: number) => void;
}) {
  const [status, setStatus] = useState<GuidanceStatus>("on_route");
  // L'écart est rattaché à son trajet : un nouveau trajet repart de zéro dès son premier affichage.
  const [tracking, setTracking] = useState({ route, state: initialOffRoute });
  const off = route !== null && tracking.route === route && tracking.state.off;
  const lastAlong = useRef<number | null>(null);
  const trackedRoute = useRef<PlannedRoute | null>(null);
  if (trackedRoute.current !== route) {
    trackedRoute.current = route;
    lastAlong.current = null;
  }

  const progress = useMemo(
    () => (route && position ? progressOn(route.positions, position, lastAlong.current) : null),
    [route, position],
  );
  useEffect(() => {
    if (progress) lastAlong.current = progress.along;
  }, [progress]);

  useEffect(() => {
    if (!progress || !position) return;
    const fix = { offset: progress.offset, accuracy: position.accuracy, timestamp: position.timestamp };
    setTracking((t) => ({ route, state: updateOffRoute(t.route === route ? t.state : initialOffRoute, fix) }));
  }, [route, progress, position]);

  // Dernières valeurs, lues au moment de chaque essai : la personne continue de marcher entre deux essais.
  const latest = useRef({ position, destination, profile, night, onReroute });
  latest.current = { position, destination, profile, night, onReroute };

  useEffect(() => {
    if (!off) {
      setStatus("on_route");
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const attempt = async () => {
      const { position: from, destination: to, profile: wanted, night: atNight } = latest.current;
      if (!from || !to) return;
      // Pendant les nouveaux essais, on garde le message « serveur injoignable » à l'écran.
      if (failures === 0) setStatus("rerouting");
      try {
        const response = await api.itineraries({ lat: from.lat, lng: from.lng }, to, atNight);
        if (cancelled) return;
        const index = routeIndexFor(response.routes, wanted);
        if (index < 0) throw new Error("Aucun trajet pour ce profil");
        latest.current.onReroute(response, index);
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ServerUnreachableError) {
          failures++;
          setStatus("offline");
          timer = setTimeout(attempt, retryDelay(failures));
        } else {
          failures = 0;
          setStatus("no_route");
          timer = setTimeout(attempt, NO_ROUTE_DELAY_MS);
        }
      }
    };
    void attempt();
    // Annulé si la personne rejoint le trajet, arrête la navigation ou reçoit un nouveau trajet.
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [route, off]);

  return { status, progress, next: route && progress ? nextStep(route.steps, progress.along) : null };
}
