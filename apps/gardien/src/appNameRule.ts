/**
 * Nom de l'app selon les langues du téléphone, dans l'ordre de préférence : Berger en français, Shepherd sinon.
 * Même choix que le système pour le nom sous l'icône : la première langue que l'app propose (en ou fr), sinon l'anglais.
 */
export function appNameFor(languages: readonly (string | null)[]): "Berger" | "Shepherd" {
  return languages.find((l) => l === "fr" || l === "en") === "fr" ? "Berger" : "Shepherd";
}
