/**
 * Système d'entraide : une personne abonnée déclenche une alerte, des "Gardiens"
 * (personnes qui offrent leur aide) répondent. Une récompense n'est éligible que
 * si une plainte a été déposée, que l'auteur a été identifié ou interpellé, ET
 * qu'il existe une preuve incontestable de l'intervention du Gardien.
 *
 * AUCUN paiement réel n'est implémenté : la rémunération au résultat est le
 * principal risque juridique du projet (voir docs/LEGAL-SECURITE.md) et attend
 * l'avis d'un avocat.
 */

export type AlertStatus = "ouverte" | "prise_en_charge" | "resolue" | "annulee";

export type ClaimStatus =
  | "en_attente_plainte"
  | "en_attente_enquete"
  | "en_attente_preuve"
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

/**
 * Preuves de l'intervention, chacune vérifiée par un modérateur avant d'être enregistrée.
 * - attestation_officielle : attestation des forces de l'ordre ou pièce judiciaire qui mentionne l'aide du Gardien
 * - video_horodatee : vidéo filmée depuis l'app pendant l'alerte (horodatage et position signés par le serveur)
 * - temoin_independant : témoignage d'une personne sans lien avec le Gardien ni la victime, identité vérifiée
 * - presence_gps : trace GPS de l'app montrant le Gardien sur place pendant l'alerte
 */
export type ProofType = "attestation_officielle" | "video_horodatee" | "temoin_independant" | "presence_gps";

export interface Proof {
  type: ProofType;
  /** Référence interne du document (jamais publique). */
  reference: string;
  /** Identifiant du modérateur qui a vérifié la preuve. */
  verifiedBy: string;
  verifiedAt: string;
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
  /** Preuves vérifiées de l'intervention. */
  proofs?: Proof[];
  amountCents?: number;
  /** Date à laquelle la demande est devenue éligible (pour le fonds mensuel). */
  awardedAt?: string;
  reason?: string;
}

/** Prix de l'abonnement Protection, décidé par Antoine le 26 déc. 2026. */
export const PROTECTION_PRICE_CENTS = 200;

export const SUBSCRIPTION_PLANS = [
  {
    id: "gratuit",
    name: "Gratuit",
    priceCentsPerMonth: 0,
    features: ["Carte des zones", "Itinéraire sûr", "Signalement d'incidents", "Appels d'urgence"],
  },
  {
    id: "protection",
    name: "Protection",
    priceCentsPerMonth: PROTECTION_PRICE_CENTS,
    features: [
      "1 alerte par mois aux Gardiens proches",
      "Non cumulable : une alerte non utilisée est perdue à la fin du mois",
      "Après une alerte, il faut avoir porté plainte pour pouvoir en utiliser une autre",
    ],
  },
  {
    id: "gardien",
    name: "Gardien",
    priceCentsPerMonth: 0,
    features: ["Recevoir les alertes proches", "Récompenses éligibles après vérification d'identité"],
  },
] as const;

/** Part des abonnements versée au fonds de récompenses. */
export const REWARD_POOL_SHARE = 0.3;
/** Part du fonds mensuel attribuée à une intervention (avant progression). */
export const REWARD_BASE_SHARE_OF_POOL = 0.005;
export const MIN_REWARD_CENTS = 2_000;
export const MAX_REWARD_CENTS = 50_000;

/**
 * Progression selon le nombre de récompenses déjà validées pour le Gardien.
 * Paliers : 0 → ×1 ; 1 à 2 → ×1,25 ; 3 à 5 → ×1,5 ; 6 et plus → ×2.
 */
export const PROGRESSION_STEPS: { minPastRewards: number; multiplier: number }[] = [
  { minPastRewards: 6, multiplier: 2 },
  { minPastRewards: 3, multiplier: 1.5 },
  { minPastRewards: 1, multiplier: 1.25 },
  { minPastRewards: 0, multiplier: 1 },
];

/** Données nécessaires au calcul du montant. */
export interface RewardContext {
  /** Abonnements Protection actifs sur la période (le mois). */
  activeSubscribers: number;
  /** Prix mensuel de l'abonnement en centimes. */
  subscriptionPriceCents: number;
  /** Montant déjà attribué sur la période, en centimes. */
  alreadyAwardedCents: number;
  /** Récompenses déjà validées pour ce Gardien (toutes périodes). */
  guardianPastRewards: number;
}

export const DEFAULT_REWARD_CONTEXT: RewardContext = {
  activeSubscribers: 0,
  subscriptionPriceCents: PROTECTION_PRICE_CENTS,
  alreadyAwardedCents: 0,
  guardianPastRewards: 0,
};

/**
 * Preuve incontestable :
 * - une attestation officielle (forces de l'ordre ou justice) ; OU
 * - une vidéo horodatée de l'app ET un témoin indépendant ;
 * et dans tous les cas la présence GPS du Gardien sur place pendant l'alerte.
 */
export function hasUndeniableProof(proofs: Proof[] = []): boolean {
  const verified = proofs.filter((p) => p.verifiedBy && p.reference);
  const has = (t: ProofType) => verified.some((p) => p.type === t);
  if (!has("presence_gps")) return false;
  return has("attestation_officielle") || (has("video_horodatee") && has("temoin_independant"));
}

/** Fait avancer une demande de récompense selon les éléments fournis. */
export function evaluateClaim(
  claim: RewardClaim,
  alert: Alert,
  ctx: RewardContext = DEFAULT_REWARD_CONTEXT,
): RewardClaim {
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
  if (!hasUndeniableProof(claim.proofs)) {
    return { ...claim, status: "en_attente_preuve" };
  }
  const amountCents = rewardAmount(alert, ctx);
  if (amountCents <= 0) {
    return { ...claim, status: "en_attente_preuve", reason: "Fonds de récompenses épuisé pour la période." };
  }
  return { ...claim, status: "eligible", amountCents, awardedAt: new Date().toISOString() };
}

/** Fonds mensuel : part des abonnements actifs. */
export function rewardPoolCents(ctx: RewardContext): number {
  return Math.round(ctx.activeSubscribers * ctx.subscriptionPriceCents * REWARD_POOL_SHARE);
}

/**
 * Montant pour un Gardien :
 * 1. proportionnel au fonds (donc au nombre d'abonnements), borné entre 20 € et 500 € ;
 * 2. progressif selon ses récompenses passées ;
 * 3. partagé entre les Gardiens qui ont répondu ;
 * 4. jamais plus que ce qui reste dans le fonds de la période.
 */
export function rewardAmount(alert: Alert, ctx: RewardContext = DEFAULT_REWARD_CONTEXT): number {
  const pool = rewardPoolCents(ctx);
  const base = Math.min(MAX_REWARD_CENTS, Math.max(MIN_REWARD_CENTS, pool * REWARD_BASE_SHARE_OF_POOL));
  const step = PROGRESSION_STEPS.find((s) => ctx.guardianPastRewards >= s.minPastRewards)!;
  const responders = Math.max(1, alert.responderIds.length);
  const amount = Math.min(MAX_REWARD_CENTS, (base * step.multiplier) / responders);
  const remaining = Math.max(0, pool - ctx.alreadyAwardedCents);
  return Math.round(Math.min(amount, remaining));
}
