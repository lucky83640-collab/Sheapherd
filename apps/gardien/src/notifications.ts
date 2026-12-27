import Constants from "expo-constants";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import type { GuardianApi, Profile } from "./api";
import { setBackgroundTracking } from "./background";
import { formatRadius } from "./geo";

/**
 * Peut-on prévenir ce Gardien quand l'app n'est pas ouverte ?
 * « indisponible » : ce serveur ou cette version de l'app n'envoie pas de notifications.
 */
export type ClosedAppAlerts = "inconnu" | "actif" | "a_activer" | "refuse" | "indisponible";

// App à l'écran : elle affiche déjà l'alerte et vibre, une bannière ferait doublon.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
});

async function expoToken(): Promise<string> {
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) throw new Error("extra.eas.projectId manque dans app.json");
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

export function useClosedAppAlerts(api: GuardianApi, profile: Profile, helping: boolean) {
  const [status, setStatus] = useState<ClosedAppAlerts>("inconnu");

  /** Relit les autorisations, et redonne au serveur l'adresse du téléphone, qui peut changer. */
  const refresh = useCallback(async () => {
    try {
      const [push, location] = [await Notifications.getPermissionsAsync(), await Location.getBackgroundPermissionsAsync()];
      if (push.granted && location.granted) {
        const { notifications } = await api.pushToken(await expoToken());
        setStatus(notifications ? "actif" : "indisponible");
      } else {
        const refused = (!push.granted && !push.canAskAgain) || (!location.granted && !location.canAskAgain);
        setStatus(refused ? "refuse" : "a_activer");
      }
    } catch (e) {
      console.warn("Notifications indisponibles", e);
      setStatus("indisponible");
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      void refresh();
      // Ce qui était affiché sur l'écran verrouillé est maintenant dans l'app.
      Notifications.dismissAllNotificationsAsync().catch(() => undefined);
    });
    return () => sub.remove();
  }, [refresh]);

  useEffect(() => {
    void setBackgroundTracking(helping ? "aide" : profile.available && status === "actif" ? "veille" : "arret");
  }, [helping, profile.available, status]);

  const ask = useCallback(async () => {
    try {
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("alertes", {
          name: "Alertes",
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 500, 250, 500],
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });
      }
      await Notifications.requestPermissionsAsync();
      // Le téléphone n'accepte « Toujours » qu'après « Lorsque l'app est active ».
      if ((await Location.requestForegroundPermissionsAsync()).granted) await Location.requestBackgroundPermissionsAsync();
    } catch (e) {
      console.warn("Autorisations impossibles à demander", e);
    }
    await refresh();
  }, [refresh]);

  /** Explique avant de demander : le téléphone ne pose ces questions qu'une fois. */
  const propose = useCallback(() => {
    if (status === "refuse") {
      Alert.alert("Autorisations manquantes", "Dans les réglages du téléphone, autorise les notifications, et la position sur « Toujours ».", [
        { text: "Plus tard", style: "cancel" },
        { text: "Ouvrir les réglages", onPress: () => void Linking.openSettings() },
      ]);
    } else if (status === "a_activer") {
      Alert.alert(
        "Être prévenu sans ouvrir l'app ?",
        `Il faut autoriser les notifications, puis la position sur « Toujours ». Seuls les Gardiens à moins de ${formatRadius(Math.max(...profile.radiusChoices))} sont prévenus : quand tu es disponible, l'app envoie donc ta position précise, même fermée. Seule la dernière est gardée, 30 minutes au plus. Personne ne la voit. Cela use plus de batterie. En pause, l'app n'envoie rien.`,
        [
          { text: "Plus tard", style: "cancel" },
          { text: "Continuer", onPress: () => void ask() },
        ],
      );
    }
  }, [status, ask, profile.radiusChoices]);

  return { status, propose };
}
