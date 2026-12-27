/** Réglages de l'app et règles qui en dépendent. Sans React Native, pour être testé seul. */
export type AlertLevel = 2 | 3 | 4;

export interface AppSettings {
  /** Zones de vigilance colorées sur la carte (même réglage que le bouton « couches »). */
  showZones: boolean;
  showLegend: boolean;
  /** Bandeau à l'entrée et à la sortie d'une zone, quand l'app est ouverte. */
  zoneAlerts: boolean;
  /** Niveau de vigilance à partir duquel on est averti. */
  alertLevel: AlertLevel;
  vibration: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  showZones: true,
  showLegend: true,
  zoneAlerts: true,
  alertLevel: 2,
  vibration: true,
};

export const ALERT_LEVELS: { value: AlertLevel; label: string }[] = [
  { value: 2, label: "Modérée" },
  { value: 3, label: "Élevée" },
  { value: 4, label: "Très élevée" },
];

/** Relit des réglages enregistrés : tout ce qui manque ou n'est pas valable reprend sa valeur de départ. */
export function parseSettings(raw: unknown): AppSettings {
  let saved: Record<string, unknown> = {};
  try {
    const value: unknown = typeof raw === "string" ? JSON.parse(raw) : null;
    if (value && typeof value === "object") saved = value as Record<string, unknown>;
  } catch {
    // Contenu illisible : réglages de départ.
  }
  const bool = (key: "showZones" | "showLegend" | "zoneAlerts" | "vibration") => {
    const value = saved[key];
    return typeof value === "boolean" ? value : DEFAULT_SETTINGS[key];
  };
  return {
    showZones: bool("showZones"),
    showLegend: bool("showLegend"),
    zoneAlerts: bool("zoneAlerts"),
    alertLevel: ALERT_LEVELS.find((l) => l.value === saved.alertLevel)?.value ?? DEFAULT_SETTINGS.alertLevel,
    vibration: bool("vibration"),
  };
}

export interface ZoneAlert {
  kind: "enter" | "leave";
  vibrate: boolean;
}

/** Alerte à donner quand le niveau passe de `prev` à `level`, ou null. On vibre à partir de « élevée ». */
export function zoneAlert(prev: number | null, level: number, settings: AppSettings): ZoneAlert | null {
  if (!settings.zoneAlerts || prev === null || prev === level) return null;
  if (level >= settings.alertLevel && level > prev) {
    return { kind: "enter", vibrate: settings.vibration && level >= 3 };
  }
  if (level < settings.alertLevel && prev >= settings.alertLevel) return { kind: "leave", vibrate: false };
  return null;
}
