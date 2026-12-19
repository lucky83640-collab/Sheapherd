import * as Location from "expo-location";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";

export interface UserPosition {
  lat: number;
  lng: number;
  /** Précision horizontale en mètres (rayon du cercle autour du point). */
  accuracy: number | null;
  /** Cap en degrés (0 = nord), ou null si inconnu. */
  heading: number | null;
  /** Vitesse en m/s, ou null si inconnue. */
  speed: number | null;
  timestamp: number;
}

export type LocationStatus =
  | "idle" // l'utilisateur n'a pas encore accepté
  | "requesting"
  | "denied" // refus, on peut redemander
  | "blocked" // refus définitif : il faut passer par les réglages
  | "unavailable" // services de localisation coupés
  | "watching";

/**
 * Suit la position de l'utilisateur en direct (premier plan uniquement).
 *
 * Confidentialité (RGPD) : rien ne démarre tant que `start()` n'a pas été
 * appelé après un consentement explicite. La position reste en mémoire sur
 * le téléphone : ce hook ne l'envoie à aucun serveur et ne l'enregistre pas.
 */
export function useUserLocation() {
  const [status, setStatus] = useState<LocationStatus>("idle");
  const [position, setPosition] = useState<UserPosition | null>(null);
  const [error, setError] = useState<string | null>(null);
  const subs = useRef<Location.LocationSubscription[]>([]);
  const compassHeading = useRef<number | null>(null);

  const stopWatching = useCallback(() => {
    subs.current.forEach((s) => s.remove());
    subs.current = [];
  }, []);

  const startWatching = useCallback(async () => {
    stopWatching();
    if (!(await Location.hasServicesEnabledAsync())) {
      setStatus("unavailable");
      return;
    }

    // Affiche vite une première position approximative, puis la précise.
    const last = await Location.getLastKnownPositionAsync();
    if (last) setPosition(toPosition(last, compassHeading.current));

    subs.current.push(
      await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 },
        (loc) => setPosition(toPosition(loc, compassHeading.current)),
      ),
    );

    // La boussole donne le cap même à l'arrêt (le GPS ne le donne qu'en mouvement).
    try {
      subs.current.push(
        await Location.watchHeadingAsync((h) => {
          const value = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
          compassHeading.current = value;
          setPosition((p) => (p && (p.speed ?? 0) < 1 ? { ...p, heading: value } : p));
        }),
      );
    } catch {
      // Pas de boussole sur cet appareil : on garde le cap du GPS.
    }
    setStatus("watching");
  }, [stopWatching]);

  /** À appeler seulement quand l'utilisateur a accepté de partager sa position avec l'app. */
  const start = useCallback(async () => {
    setError(null);
    setStatus("requesting");
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") {
        setStatus(perm.canAskAgain ? "denied" : "blocked");
        return;
      }
      await startWatching();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("denied");
    }
  }, [startWatching]);

  const stop = useCallback(() => {
    stopWatching();
    setPosition(null);
    setStatus("idle");
  }, [stopWatching]);

  const openSettings = useCallback(() => Linking.openSettings(), []);

  // Économie de batterie : on coupe le suivi quand l'app passe en arrière-plan.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (status !== "watching") return;
      if (state === "active") void startWatching();
      else stopWatching();
    });
    return () => sub.remove();
  }, [status, startWatching, stopWatching]);

  // Si la permission a déjà été donnée lors d'une session précédente, on reprend directement.
  useEffect(() => {
    let cancelled = false;
    Location.getForegroundPermissionsAsync().then((perm) => {
      if (!cancelled && perm.status === "granted") {
        setStatus("requesting");
        void startWatching();
      }
    });
    return () => {
      cancelled = true;
      stopWatching();
    };
  }, [startWatching, stopWatching]);

  return { status, position, error, start, stop, openSettings };
}

function toPosition(loc: Location.LocationObject, compass: number | null): UserPosition {
  const { latitude, longitude, accuracy, heading, speed } = loc.coords;
  const moving = (speed ?? 0) >= 1;
  return {
    lat: latitude,
    lng: longitude,
    accuracy: accuracy ?? null,
    heading: moving && heading != null && heading >= 0 ? heading : compass,
    speed: speed != null && speed >= 0 ? speed : null,
    timestamp: loc.timestamp,
  };
}
