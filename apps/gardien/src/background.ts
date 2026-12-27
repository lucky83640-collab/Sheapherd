import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { ApiError, guardianApi, isAssigned, type LatLng } from "./api";
import { session } from "./session";

/**
 * Position envoyée quand l'app n'est pas à l'écran.
 * - Veille : disponible, sans alerte. Position arrondie, pour savoir qui est proche sans suivre chaque pas.
 * - Aide : retenu et en route. Position exacte, car la personne aidée voit le Gardien arriver.
 * Rien ne tourne quand le Gardien n'est pas disponible.
 *
 * Ce fichier est chargé par index.ts, hors de tout composant : le téléphone peut réveiller l'app sans l'afficher.
 */
const WATCH = "gardien-veille";
const HELP = "gardien-aide";

/** Environ 250 m : le serveur n'a pas besoin de mieux pour choisir qui prévenir. */
const GRID_DEGREES = 0.0025;
const rounded = (p: LatLng): LatLng => ({
  lat: Math.round(p.lat / GRID_DEGREES) * GRID_DEGREES,
  lng: Math.round(p.lng / GRID_DEGREES) * GRID_DEGREES,
});

type Batch = TaskManager.TaskManagerTaskBody<{ locations: Location.LocationObject[] }>;

const send = (prepare: (p: LatLng) => LatLng) => async ({ data, error }: Batch) => {
  // App à l'écran : useGuardian envoie déjà la position exacte.
  if (error || AppState.currentState === "active") return;
  const last = data.locations.at(-1);
  const token = await session.load();
  if (!last) return;
  if (!token) return setBackgroundTracking("arret");
  try {
    const { alert } = await guardianApi(token).signal(prepare({ lat: last.coords.latitude, lng: last.coords.longitude }));
    await setBackgroundTracking(isAssigned(alert) ? "aide" : "veille");
  } catch (e) {
    // Sans réseau, le prochain déplacement réessaiera.
    if (e instanceof ApiError && e.status === 401) await setBackgroundTracking("arret");
  }
};

TaskManager.defineTask(WATCH, send(rounded));
TaskManager.defineTask(HELP, send((p) => p));

const OPTIONS: Record<string, Location.LocationTaskOptions> = {
  [WATCH]: {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 250,
    timeInterval: 5 * 60_000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: false,
  },
  [HELP]: {
    accuracy: Location.Accuracy.High,
    distanceInterval: 10,
    timeInterval: 10_000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: "Tu aides quelqu'un",
      notificationBody: "Ta position est partagée jusqu'à la fin de l'aide.",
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
