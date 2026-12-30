import { API_URL, type LatLng } from "../api";

export type HelpStatus = "ouverte" | "prise_en_charge" | "resolue" | "annulee" | "expiree";

export interface HelpAlert {
  id: string;
  status: HelpStatus;
  createdAt: string;
  /** Personne n'a accepté depuis une minute. Ne dit pas s'il y avait un Gardien à portée. */
  noAnswer: boolean;
  /** Un Gardien avait accepté, mais il a renoncé ou ne répond plus. Absent si le serveur est plus ancien que l'app. */
  guardianLeft?: boolean;
  /**
   * Présent seulement si un Gardien a accepté et a été retenu.
   * Jamais sa position ni sa distance : seulement un temps d'arrivée en minutes.
   */
  guardian: { firstName: string; minutes: number | null; silentForMs: number; arrived: boolean } | null;
  codeWord: string | null;
  messages: { from: "gardien" | "personne"; text: string; at: string }[];
  helped: { confirmed: boolean | null } | null;
  complaintRequired: boolean;
}

/** Position et précision du GPS, en mètres. */
export interface Fix {
  position: LatLng;
  accuracy: number | null;
}

export type RefusalReason = "abonnement_requis" | "plainte_requise" | "limite_mensuelle" | "annulee" | "code_invalide";

export interface SubscriptionState {
  active: boolean;
  provider: "test" | "apple" | "google" | null;
  /** Date de fin après un arrêt. null : se renouvelle chaque mois. */
  endsAt: string | null;
  alert: { allowed: boolean; reason?: RefusalReason };
}

/** status 0 : serveur injoignable ou réponse illisible, donc résultat inconnu. */
export class HelpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason?: RefusalReason,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 8_000;

async function call<T>(path: string, token?: string, method = "GET", body?: object): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/entraide${path}`, {
      method,
      signal: abort.signal,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return undefined as T;
    // Un refus peut venir d'un intermédiaire, sans texte lisible : le code suffit.
    const data = (await (res.ok ? res.json() : res.json().catch(() => ({})))) as T & { error?: unknown; reason?: HelpError["reason"] };
    if (!res.ok) throw new HelpError(res.status, typeof data.error === "string" ? data.error : `Erreur ${res.status}`, data.reason);
    return data;
  } catch (e) {
    if (e instanceof HelpError && e.status < 500) throw e;
    throw new HelpError(0, "Pas de connexion au serveur");
  } finally {
    clearTimeout(timer);
  }
}

export const helpApi = {
  status: () => call<{ alerts: "ferme" | "test"; maxMeters: number; codeRequired?: boolean }>("/statut"),
  register: (firstName: string, code?: string) => call<{ token: string }>("/personnes", undefined, "POST", { firstName, code }),
  latest: (token: string) => call<{ alert: HelpAlert | null }>("/alertes/derniere", token).then((r) => r.alert),
  /** Sans risque de doublon : le même numéro de demande ne crée qu'une alerte. */
  create: (token: string, here: Fix, requestId: string, firstName?: string) =>
    call<HelpAlert>("/alertes", token, "POST", { ...here, requestId, firstName }),
  /** Annule une demande sans savoir si elle est arrivée. Renvoie la dernière alerte connue du serveur. */
  cancelRequest: (token: string, requestId: string) =>
    call<{ alert: HelpAlert | null }>("/alertes/annuler", token, "POST", { requestId }).then((r) => r.alert),
  subscription: (token: string) => call<SubscriptionState>("/abonnement", token),
  /** Abonnement d'essai, sans paiement. */
  subscribeTest: (token: string) => call<SubscriptionState>("/abonnement", token, "POST", { provider: "test" }),
  unsubscribe: (token: string) => call<SubscriptionState>("/abonnement", token, "DELETE"),
  removeAccount: (token: string) => call<void>("/compte", token, "DELETE"),
  move: (token: string, id: string, here: Fix) => call<HelpAlert>(`/alertes/${id}/position`, token, "PUT", here),
  stop: (token: string, id: string) => call<HelpAlert>(`/alertes/${id}/arreter`, token, "POST", {}),
  message: (token: string, id: string, text: string) => call<HelpAlert>(`/alertes/${id}/messages`, token, "POST", { text }),
  confirm: (token: string, id: string, helped: boolean) => call<HelpAlert>(`/alertes/${id}/confirmer`, token, "POST", { helped }),
  complaint: (token: string, id: string, reference: string) => call<HelpAlert>(`/alertes/${id}/plainte`, token, "POST", { reference }),
};

export const isActive = (a: HelpAlert | null) => a?.status === "ouverte" || a?.status === "prise_en_charge";
