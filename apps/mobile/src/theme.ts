/**
 * Style inspiré de Kamto (l'autre app d'Antoine) : look iOS natif, carte plein écran,
 * cartes « verre dépoli » claires, boutons carrés arrondis bleu système, gris systemGray au démarrage.
 */
export const colors = {
  background: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceMuted: "#F2F2F7", // iOS systemGroupedBackground
  glass: "rgba(250, 250, 250, 0.84)",
  control: "rgba(235, 235, 240, 0.92)",
  text: "#000000",
  muted: "rgba(60, 60, 67, 0.6)", // iOS secondaryLabel
  border: "rgba(60, 60, 67, 0.18)",
  primary: "#007AFF", // iOS systemBlue
  primarySoft: "rgba(0, 122, 255, 0.12)",
  walker: "#1976D2", // point « Ma position »
  danger: "#FF3B30", // iOS systemRed
  watch: "#D32F2F",
  clear: "#2E7D32",
  splash: "#8E8E93", // iOS systemGray
};

export const radius = { pill: 25, card: 16, sheet: 22, button: 11, control: 11 };

/** Ombre douce des éléments flottants sur la carte. */
export const shadow = {
  shadowColor: "#000",
  shadowOpacity: 0.16,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 6,
};

/** Couleur de remplissage d'une zone selon son niveau de danger (0 à 4). */
export const dangerColors = [
  "rgba(46, 160, 67, 0.25)",
  "rgba(160, 190, 40, 0.30)",
  "rgba(240, 180, 0, 0.35)",
  "rgba(235, 110, 20, 0.40)",
  "rgba(209, 43, 43, 0.45)",
];

/** Niveaux de vigilance (0 à 4) : remplissage des cellules et pastilles de légende. */
export const vigilanceFill = [
  "rgba(52, 199, 89, 0.12)",
  "rgba(255, 204, 0, 0.20)",
  "rgba(255, 149, 0, 0.27)",
  "rgba(255, 94, 58, 0.33)",
  "rgba(190, 20, 30, 0.42)",
];
export const vigilanceSolid = ["#34C759", "#FFCC00", "#FF9500", "#FF5E3A", "#C4161C"];

/** Commune sans chiffres officiels publiés : gris neutre, ni rassurant ni alarmant. */
export const noDataFill = "rgba(142, 142, 147, 0.16)";
export const noDataSolid = "#8E8E93";

/** Vitesse de marche (4,8 km/h), la même que le serveur. */
export const WALK_M_PER_MIN = 80;
