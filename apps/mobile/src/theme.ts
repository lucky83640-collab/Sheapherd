/**
 * Style assorti au logo (hache et bâton de berger) : fond crème, manche en bois pour les actions,
 * acier pour les éléments secondaires, contours noirs épais.
 */
export const colors = {
  background: "#FBF6EE", // crème, le fond du logo
  surface: "#FFFDF9",
  glass: "rgba(251, 246, 238, 0.93)",
  steel: "#DEDBD8",
  steelDark: "#6B6663",
  ink: "#15100E", // contours du logo
  text: "#15100E",
  muted: "#665D57",
  border: "#CFC6BA",
  primary: "#6B3420", // bois du manche
  primarySoft: "rgba(107, 52, 32, 0.12)",
  onPrimary: "#FBF6EE",
  walker: "#1976D2", // point « Ma position » : bleu, seule couleur froide, pour ressortir sur la carte
  danger: "#C62820",
  warning: "#9A3F08",
};

export const radius = { card: 16, sheet: 22, button: 12, control: 12 };

/** Contour noir des cartes et des boutons, comme le trait du logo. */
export const outline = { borderWidth: 2, borderColor: colors.ink };

/** Ombre douce des éléments flottants sur la carte. */
export const shadow = {
  shadowColor: colors.ink,
  shadowOpacity: 0.18,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 3 },
  elevation: 6,
};

/** Niveaux de vigilance (0 à 4) : remplissage des cellules et pastilles de légende. */
export const vigilanceFill = [
  "rgba(52, 168, 83, 0.12)",
  "rgba(255, 204, 0, 0.24)",
  "rgba(255, 149, 0, 0.32)",
  "rgba(240, 80, 30, 0.40)",
  "rgba(170, 16, 28, 0.48)",
];
export const vigilanceSolid = ["#34A853", "#FFCC00", "#FF9500", "#F0501E", "#AA101C"];

/** Vitesse de marche (4,8 km/h), la même que le serveur. */
export const WALK_M_PER_MIN = 80;
