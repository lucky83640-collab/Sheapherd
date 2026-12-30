import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import type { Fix } from "./api";
import { toFix } from "./locate";

/**
 * Position pendant une alerte, même écran verrouillé ou app en arrière-plan : le Gardien doit savoir où aller.
 * Tant qu'elle est suivie, le téléphone laisse aussi l'app donner et demander des nouvelles.
 * Démarre seulement avec une alerte, et s'arrête avec elle.
 *
 * Ce fichier est chargé par index.ts, hors de tout composant : le téléphone garde la tâche en mémoire.
 */
const TASK = "alerte-position";

let listener: ((fix: Fix) => void) | null = null;
let watcher: Location.LocationSubscription | null = null;

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  const last = error ? undefined : data.locations.at(-1);
  if (last) listener?.(toFix(last));
});

/** Un changement à la fois : un arrêt et un départ rapprochés se croiseraient. */
let queue: Promise<void> = Promise.resolve();

async function stop() {
  watcher?.remove();
  watcher = null;
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
}

/** null : arrête le suivi, y compris celui laissé par une fermeture brutale de l'app. */
export function followPosition(next: ((fix: Fix) => void) | null) {
  listener = next;
  queue = queue
    .then(async () => {
      if (listener !== next) return;
      await stop();
      if (!next) return;
      try {
        await Location.startLocationUpdatesAsync(TASK, {
          accuracy: Location.Accuracy.High,
          activityType: Location.ActivityType.OtherNavigation,
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: "Alerte en cours",
            notificationBody: "Ta position est envoyée jusqu'à la fin de l'alerte.",
          },
        });
      } catch (e) {
        // Expo Go ne sait pas le faire : la position est alors suivie seulement quand l'app est à l'écran.
        console.warn("Position en arrière-plan indisponible", e);
        watcher = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5 }, (l) => listener?.(toFix(l)));
      }
    })
    .catch((e) => console.warn("Suivi de la position impossible", e));
}
