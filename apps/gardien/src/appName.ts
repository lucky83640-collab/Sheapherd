import { getLocales } from "expo-localization";
import { appNameFor } from "./appNameRule";

/** Berger ou Shepherd, suivi de « Gardien » à l'affichage. Ne jamais l'écrire en dur dans un écran. */
export const APP_NAME = appNameFor(getLocales().map((l) => l.languageCode));
