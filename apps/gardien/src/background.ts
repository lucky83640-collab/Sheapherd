import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { ApiError, guardianApi, isAssigned, type LatLng } from "./api";
import { distanceMeters } from "./geo";
import { session } from "./session";

/**
 * Position envoyée quand l'app n'est pas à l'écran.
 * - Veille : disponible, sans alerte. Position précise, car on ne prévient que les Gardiens proches, mais envoyée peu souvent.
 * - Aide : retenu et en route. Position envoyée souvent, pour calculer son temps d'arrivée et savoir quand il est sur place.
 * Rien ne tourne quand le Gardien n'est pas disponible.
 *
 * Ce fichier est chargé par index.ts, hors de tout composant : le téléphone peut réveiller l'app sans l'afficher.
 */
const WATCH = "gardien-veille";
const HELP = "gardien-aide";

/** En veille, le téléphone fait le point chaque minute, mais n'envoie rien si le Gardien n'a pas bougé. */
const WATCH_CHECK_MS = 60_000;
const WATCH_MOVE_METERS = 40;
/** Rappel sans déplacement : le serveur efface une position sans nouvelles depuis 30 minutes. */
const WATCH_REMINDER_MS = 5 * 60_000;
/** En route, le téléphone fait le point chaque seconde : un envoi toutes les 5 s suffit. */
const HELP_SEND_MS = 5_000;
let sent: { position: LatLng; at: number } | null = null;

const worthSending = (p: LatLng) =>
  !sent || Date.now() - sent.at >= WATCH_REMINDER_MS || distanceMeters(sent.position, p) >= WATCH_MOVE_METERS;

type Batch = TaskManager.TaskManagerTaskBody<{ locations: Location.LocationObject[] }>;

const send = (always: boolean) => async ({ data, error }: Batch) => {
  // App à l'écran : useGuardian envoie déjà la position exacte.
  if (error || AppState.currentState === "active") return;
  const last = data.locations.at(-1);
  const token = await session.load();
  if (!last) return;
  const position = { lat: last.coords.latitude, lng: last.coords.longitude };
  if (always ? sent && Date.now() - sent.at < HELP_SEND_MS : !worthSending(position)) return;
  if (!token) return setBackgroundTracking("arret");
  try {
    const { alert } = await guardianApi(token).signal(position, last.coords.accuracy);
    sent = { position, at: Date.now() };
    await setBackgroundTracking(isAssigned(alert) ? "aide" : "veille");
  } catch (e) {
    // Sans réseau, le prochain déplacement réessaiera.
    if (e instanceof ApiError && e.status === 401) await setBackgroundTracking("arret");
  }
};

TaskManager.defineTask(WATCH, send(false));
TaskManager.defineTask(HELP, send(true));

const OPTIONS: Record<string, Location.LocationTaskOptions> = {
  [WATCH]: {
    accuracy: Location.Accuracy.High,
    timeInterval: WATCH_CHECK_MS,
    deferredUpdatesInterval: WATCH_CHECK_MS,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    // Android n'autorise une position régulière en arrière-plan qu'avec une notification permanente.
    foregroundService: {
      notificationTitle: "Disponible pour aider",
      notificationBody: "Ta position sert à savoir si une alerte est proche. Mets-toi en pause pour l'arrêter.",
    },
  },
  [HELP]: {
    // Sans distance minimale : à l'arrêt, le Gardien passerait pour injoignable et serait remplacé.
    accuracy: Location.Accuracy.High,
    timeInterval: 10_000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: "Tu aides quelqu'un",
      notificationBody: "Ta position sert à calculer ton arrivée. Personne ne la voit.",
    },
  },
};

/** Un changement à la fois : deux demandes rapprochées laisseraient deux suivis allumés. */
let queue: Promise<void> = Promise.resolve();

/** Sans l'autorisation « Toujours », ne fait rien : l'app suit la position seulement quand elle est ouverte. */
export function setBackgroundTracking(mode: "arret" | "veille" | "aide"): Promise<void> {
  queue = queue.then(async () => {
    try {
      const wanted = mode === "aide" ? HELP : mode === "veille" ? WATCH : null;
      const allowed = wanted !== null && (await Location.getBackgroundPermissionsAsync()).granted;
      for (const task of [WATCH, HELP]) {
        const running = await Location.hasStartedLocationUpdatesAsync(task);
        const wantedNow = allowed && task === wanted;
        if (running && !wantedNow) await Location.stopLocationUpdatesAsync(task);
        if (!running && wantedNow) await Location.startLocationUpdatesAsync(task, OPTIONS[task]);
      }
    } catch (e) {
      // Expo Go et le navigateur ne savent pas le faire.
      console.warn("Position en arrière-plan indisponible", e);
    }
  });
  return queue;
}
