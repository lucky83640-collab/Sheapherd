import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Vibration } from "react-native";
import { ApiError, isAssigned, type GuardianApi, type GuardianState, type LatLng, type Profile } from "./api";
import { useUserLocation } from "./location/useUserLocation";

const IDLE_MS = 5_000;
const ALERT_MS = 2_500;

/**
 * Tient l'app à jour : envoie la position au serveur tant que le Gardien est disponible
 * ou en train d'aider, et reçoit en retour l'alerte à afficher.
 * App fermée : voir background.ts pour la position, et notifications.ts pour les alertes.
 */
export function useGuardian(api: GuardianApi, profile: Profile, onSignedOut: () => void) {
  const location = useUserLocation();
  const { start, stop } = location;
  const [state, setState] = useState<GuardianState>({ alert: null, testimonyDue: null });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const position = useRef<LatLng | null>(null);
  const accuracy = useRef<number | null>(null);
  accuracy.current = location.position?.accuracy ?? null;
  position.current = location.position && { lat: location.position.lat, lng: location.position.lng };

  /** Numéro d'ordre : une réponse partie avant une action du Gardien ne doit pas l'écraser. */
  const version = useRef(0);
  const previous = useRef<GuardianState["alert"]>(null);

  const apply = useCallback((next: GuardianState) => {
    const before = previous.current;
    if (next.alert?.phase === "proposee" && before?.id !== next.alert.id) Vibration.vibrate([0, 500, 250, 500]);
    if (next.alert?.phase === "retenu" && before?.phase === "attente") Vibration.vibrate(400);
    if (before && !next.alert && !next.testimonyDue) {
      setNotice(
        isAssigned(before)
          ? "L'alerte est terminée. Merci d'avoir été là."
          : before.phase === "attente"
            ? "Un autre Gardien y va, ou l'alerte est terminée. Merci."
            : "Cette alerte n'a plus besoin d'aide.",
      );
    } else if (next.alert) setNotice(null);
    previous.current = next.alert;
    setState(next);
  }, []);

  const failed = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return onSignedOut();
      setError(e instanceof Error ? e.message : String(e));
    },
    [onSignedOut],
  );

  /** Lance une action du Gardien et affiche son résultat. Renvoie false en cas d'échec. */
  const act = useCallback(
    async (action: () => Promise<GuardianState>, silent = false): Promise<boolean> => {
      version.current++;
      try {
        const next = await action();
        version.current++;
        if (silent) previous.current = null;
        apply(next);
        setError(null);
        return true;
      } catch (e) {
        failed(e);
        return false;
      }
    },
    [apply, failed],
  );

  // Reprend une aide ou un témoignage laissés en cours à la dernière ouverture.
  // Et rattrape ce qui s'est passé pendant que l'app n'était pas à l'écran, par exemple en touchant une notification.
  useEffect(() => {
    void act(() => api.state());
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void act(() => api.state());
    });
    return () => sub.remove();
  }, [api, act]);

  const helping = isAssigned(state.alert);
  const tracking = profile.available || helping;
  useEffect(() => {
    if (tracking) void start();
    else stop();
  }, [tracking, start, stop]);

  const hasPosition = location.position !== null;
  const interval = state.alert ? ALERT_MS : IDLE_MS;
  useEffect(() => {
    if (!tracking || !hasPosition) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const beat = async () => {
      const sentAt = version.current;
      if (position.current && AppState.currentState !== "background") {
        try {
          const next = await api.signal(position.current, accuracy.current);
          if (!stopped && sentAt === version.current) apply(next);
          if (!stopped) setError(null);
        } catch (e) {
          if (!stopped) failed(e);
        }
      }
      if (!stopped) timer = setTimeout(beat, interval);
    };
    void beat();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api, tracking, hasPosition, interval, apply, failed]);

  return { state, location, error, notice, dismissNotice: () => setNotice(null), act, fail: failed };
}
