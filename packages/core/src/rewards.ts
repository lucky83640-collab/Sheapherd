/**
 * Système d'entraide : une personne abonnée déclenche une alerte, des "Gardiens"
 * (personnes qui offrent leur aide) répondent. Une récompense n'est versée que
 * si une plainte a été déposée ET que l'auteur a été identifié ou interpellé.
 */

export type AlertStatus = "ouverte" | "prise_en_charge" | "resolue" | "annulee";

export type ClaimStatus =
  | "en_attente_plainte"
  | "en_attente_enquete"
  | "eligible"
  | "payee"
  | "refusee";

export interface Alert {
  id: string;
  userId: string;
  createdAt: string;
  status: AlertStatus;
  responderIds: string[];
}

export interface RewardClaim {
  id: string;
  alertId: string;
  guardianId: string;
  status: ClaimStatus;
  /** Numéro du récépissé de plainte (jamais affiché publiquement). */
  complaintReference?: string;
  /** Confirmation que l'auteur a été retrouvé (validée par un modérateur). */
  offenderIdentified?: boolean;
  /** Confirmation par la victime que ce Gardien l'a aidée. */
  victimConfirmed?: boolean;
  amountCents?: number;
  reason?: string;
}

export const SUBSCRIPTION_PLANS = [
  {
    id: "gratuit",
    name: "Gratuit",
    priceCentsPerMonth: 0,
    features: ["Carte des zones", "Itinéraire sûr", "Signalement d'incidents", "SOS vers contacts"],
  },
  {
    id: "protection",
    name: "Protection",
    priceCentsPerMonth: 499,
    features: [
      "Tout le plan Gratuit",
      "Alerte aux Gardiens à proximité",
      "Partage de trajet en direct",
      "Suivi de plainte et accompagnement",
    ],
  },
  {
    id: "gardien",
    name: "Gardien",
    priceCentsPerMonth: 0,
    features: ["Recevoir les alertes proches", "Récompenses éligibles après vérification d'identité"],
  },
] as const;

/** Part de l'abonnement versée au fonds de récompenses. */
export const REWARD_POOL_SHARE = 0.3;
export const BASE_REWARD_CENTS = 5_000;
export const MAX_REWARD_CENTS = 50_000;

/** Fait avancer une demande de récompense selon les éléments fournis. */
export function evaluateClaim(claim: RewardClaim, alert: Alert): RewardClaim {
  if (claim.status === "payee" || claim.status === "refusee") return claim;
  if (!alert.responderIds.includes(claim.guardianId)) {
    return { ...claim, status: "refusee", reason: "Ce Gardien n'a pas répondu à l'alerte." };
  }
  if (claim.victimConfirmed === false) {
    return { ...claim, status: "refusee", reason: "La personne aidée n'a pas confirmé l'intervention." };
  }
  if (!claim.complaintReference) {
    return { ...claim, status: "en_attente_plainte" };
  }
  if (!claim.offenderIdentified || !claim.victimConfirmed) {
    return { ...claim, status: "en_attente_enquete" };
  }
  return { ...claim, status: "eligible", amountCents: rewardAmount(alert) };
}

/** Montant de base partagé entre les Gardiens qui ont répondu (plafonné). */
export function rewardAmount(alert: Alert): number {
  const responders = Math.max(1, alert.responderIds.length);
  return Math.min(MAX_REWARD_CENTS, Math.round(BASE_REWARD_CENTS / responders));
}
