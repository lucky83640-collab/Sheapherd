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

/** Envoi de l'alerte, avant toute réponse du serveur. */
export interface Sending {
  phase: "position" | "envoi" | "annulation";
  /** Essais restés sans réponse. */
  failures: number;
}

export interface Banner {
  tone: "neutral" | "warning" | "good";
  text: string;
}

/** Rappel affiché sur la carte quand l'espace SOS est refermé pendant une alerte. */
export function bannerOf(situation: Situation, sending: Sending | null, name?: string): Banner | null {
  if (sending?.phase === "annulation") return sending.failures > 0 ? { tone: "warning", text: "Annulation pas encore confirmée" } : null;
  if (sending) {
    return sending.failures > 0
      ? { tone: "warning", text: "Alerte pas confirmée. Appelle le 17." }
      : { tone: "neutral", text: "Envoi de l'alerte…" };
  }
  switch (situation) {
    case "recherche":
      return { tone: "neutral", text: "Alerte envoyée. Personne n'a encore accepté." };
    case "personne":
      return { tone: "warning", text: "Personne ne vient pour l'instant. Appelle le 17." };
    case "inconnue":
      return { tone: "warning", text: "Connexion perdue. Appelle le 17." };
    case "perdue":
      return { tone: "warning", text: "Alerte interrompue, personne ne vient. Appelle le 17." };
    case "silencieux":
      return { tone: "warning", text: `Plus de nouvelles de ${name}. Appelle le 17.` };
    case "sans_reponse":
      return { tone: "warning", text: "Aucun Gardien n'a répondu. Appelle le 17." };
    case "en_route":
      return { tone: "good", text: `${name} a accepté` };
    case "sur_place":
      return { tone: "good", text: `${name} est près de toi` };
    default:
      return null;
  }
}

/** Au-delà, la position peut ne plus être la bonne : mieux vaut laisser la personne écrire où elle est. */
const SMS_POSITION_MAX_AGE_MS = 2 * 60_000;

/**
 * SMS au 114 déjà rempli avec la position. Il passe par le réseau téléphonique : il peut partir sans Internet.
 * La personne le relit et l'envoie elle-même.
 */
export function sms114(
  position: { lat: number; lng: number; accuracy: number | null; timestamp: number } | null,
  now: number,
  ios: boolean,
): string {
  if (!position || now - position.timestamp > SMS_POSITION_MAX_AGE_MS) return "sms:114";
  const at = `${position.lat.toFixed(5)},${position.lng.toFixed(5)}`;
  const precision = position.accuracy === null ? "" : ` (à ${Math.max(1, Math.round(position.accuracy))} m près)`;
  const body = `J'ai besoin d'aide. Ma position${precision} : ${at} https://maps.google.com/?q=${at}`;
  return `sms:114${ios ? "&" : "?"}body=${encodeURIComponent(body)}`;
}
