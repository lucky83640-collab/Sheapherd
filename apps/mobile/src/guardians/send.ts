import { HelpError } from "./api";

/** Attente avant chaque nouvel essai ; la dernière se répète. */
export const RETRY_MS = [1_000, 2_000, 3_000, 5_000];
/** Au-delà, l'alerte n'a plus de sens : le serveur ferme lui aussi une alerte sans réponse après 15 minutes. */
export const GIVE_UP_MS = 15 * 60_000;

export interface SendOptions {
  /** Relu avant chaque essai et après chaque attente. */
  cancelled: () => boolean;
  /** Nombre d'essais restés sans réponse. */
  onFailure?: (failures: number) => void;
  wait: (ms: number) => Promise<void>;
  now?: () => number;
  delays?: number[];
  limitMs?: number;
}

export type SendResult<T> = { done: true; value: T } | { done: false; why: "annule" | "trop_long" };

/** Pas de réseau, serveur en panne ou débordé : un autre essai peut réussir. Un refus clair, lui, est définitif. */
export const canRetry = (e: unknown) => e instanceof HelpError && (e.status === 0 || e.status === 429);

/** Recommence tant que le serveur n'a pas répondu. Un refus du serveur est relancé tel quel. */
export async function sendUntilAnswered<T>(attempt: () => Promise<T>, o: SendOptions): Promise<SendResult<T>> {
  const now = o.now ?? Date.now;
  const delays = o.delays ?? RETRY_MS;
  const startedAt = now();
  for (let failures = 0; ; ) {
    if (o.cancelled()) return { done: false, why: "annule" };
    try {
      return { done: true, value: await attempt() };
    } catch (e) {
      if (!canRetry(e)) throw e;
    }
    if (o.cancelled()) return { done: false, why: "annule" };
    if (now() - startedAt >= (o.limitMs ?? GIVE_UP_MS)) return { done: false, why: "trop_long" };
    failures++; // à part : sans onFailure, l'argument ne serait pas évalué
    o.onFailure?.(failures);
    await o.wait(delays[Math.min(failures, delays.length) - 1]);
  }
}

/** Numéro d'une demande d'alerte : le serveur s'en sert pour ne pas la créer deux fois. Ce n'est pas un secret. */
export const newRequestId = (now = Date.now(), random = Math.random) =>
  `${now.toString(36)}-${Array.from({ length: 4 }, () => Math.floor(random() * 36 ** 5).toString(36).padStart(5, "0")).join("")}`;
