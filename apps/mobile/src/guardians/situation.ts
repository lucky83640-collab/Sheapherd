import type { HelpAlert } from "./api";

/** Au-delà, la dernière réponse du serveur est trop vieille pour affirmer quoi que ce soit. */
export const STALE_MS = 20_000;
/** Au-delà, on prévient que le Gardien ne donne plus de nouvelles. */
export const SILENT_MS = 60_000;

export type Situation =
  | "aucune"
  | "inconnue" // plus de réponse du serveur : on ne sait pas si quelqu'un vient
  | "perdue" // le serveur ne connaît plus l'alerte
  | "recherche" // envoyée, personne n'a accepté
  | "personne" // périmètre au maximum, toujours personne
  | "en_route"
  | "silencieux" // accepté, mais plus de nouvelles
  | "sur_place"
  | "terminee"
  | "sans_reponse"
  | "arretee";

/**
 * Ce que l'écran a le droit d'affirmer. Règle : ne jamais laisser croire qu'un Gardien arrive
 * sans une réponse récente du serveur ET un Gardien retenu qui donne des nouvelles.
 */
export function situationOf(alert: HelpAlert | null, lastAnswerAt: number, now: number, lost = false): Situation {
  if (lost) return "perdue";
  if (!alert) return "aucune";
  if (alert.status === "resolue") return "terminee";
  if (alert.status === "expiree") return "sans_reponse";
  if (alert.status === "annulee") return "arretee";
  if (now - lastAnswerAt > STALE_MS) return "inconnue";
  if (alert.status !== "prise_en_charge" || !alert.guardian) return alert.noAnswer ? "personne" : "recherche";
  // Durée mesurée par le serveur, puis vieillie ici : l'heure réglée sur le téléphone n'intervient pas.
  if (alert.guardian.silentForMs + (now - lastAnswerAt) > SILENT_MS) return "silencieux";
  return alert.guardian.arrived ? "sur_place" : "en_route";
}
