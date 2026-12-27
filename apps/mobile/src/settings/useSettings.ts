import { useCallback, useState } from "react";
import { Platform, Settings as UserDefaults } from "react-native";
import { parseSettings, type AppSettings } from "./settings";

const KEY = "sheapherd.settings";

/**
 * Réglages gardés sur l'iPhone dans UserDefaults, comme dans Kamto.
 * Sur Android, React Native n'a pas d'équivalent : ils durent jusqu'à la fermeture de l'app.
 */
export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(() =>
    parseSettings(Platform.OS === "ios" ? UserDefaults.get(KEY) : null),
  );
  const update = useCallback(
    (change: Partial<AppSettings>) => {
      const next = { ...settings, ...change };
      setSettings(next);
      if (Platform.OS === "ios") UserDefaults.set({ [KEY]: JSON.stringify(next) });
    },
    [settings],
  );
  return { settings, update };
}
