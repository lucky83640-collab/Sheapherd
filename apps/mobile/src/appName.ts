import { getLocales } from "expo-localization";
import { appNameFor } from "./appNameRule";

/** Nom à afficher dans l'app. Ne jamais l'écrire en dur dans un écran. */
export const APP_NAME = appNameFor(getLocales().map((l) => l.languageCode));
