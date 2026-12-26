import { randomUUID } from "node:crypto";
import { DEFAULT_REWARD_CONTEXT, type Alert, type RewardContext, type Incident, type RewardClaim } from "@sheapherd/core";
import { StreetNetwork } from "./navigation/streets.js";
import { VigilanceGrid } from "./vigilance/grid.js";

/**
 * Stockage en mémoire pour démarrer. À remplacer par PostgreSQL + PostGIS
 * (voir docs/ARCHITECTURE.md).
 */
export class Store {
  /** Signalements reçus. Vide au démarrage : aucune donnée fictive ne doit influencer les zones ni les trajets. */
  incidents: Incident[];
  alerts: Alert[] = [];
  claims: RewardClaim[] = [];
  vigilance = new VigilanceGrid();
  /** Réseau de rues OpenStreetMap (null si data/marseille-rues.json.gz est absent). */
  streets: StreetNetwork | null;
  /** Abonnements Protection actifs : valeur de démonstration en attendant la facturation. */
  activeSubscribers = 1_000;

  constructor(incidents: Incident[] = []) {
    this.incidents = [...incidents];
    this.streets = StreetNetwork.load(this.vigilance, this.incidents);
  }

  /** Contexte de calcul d'une récompense pour un Gardien, sur le mois en cours. */
  rewardContext(guardianId: string, now = new Date()): RewardContext {
    const month = now.toISOString().slice(0, 7);
    const awarded = this.claims.filter((c) => c.status === "eligible" || c.status === "payee");
    return {
      ...DEFAULT_REWARD_CONTEXT,
      activeSubscribers: this.activeSubscribers,
      alreadyAwardedCents: awarded
        .filter((c) => (c.awardedAt ?? "").startsWith(month))
        .reduce((sum, c) => sum + (c.amountCents ?? 0), 0),
      guardianPastRewards: awarded.filter((c) => c.guardianId === guardianId).length,
    };
  }

  addIncident(data: Omit<Incident, "id" | "reportedAt" | "verified">): Incident {
    const incident: Incident = { ...data, id: randomUUID(), reportedAt: new Date().toISOString(), verified: false };
    this.incidents.push(incident);
    this.streets?.refreshVigilance(this.incidents);
    return incident;
  }

  createAlert(userId: string): Alert {
    const alert: Alert = { id: randomUUID(), userId, createdAt: new Date().toISOString(), status: "ouverte", responderIds: [] };
    this.alerts.push(alert);
    return alert;
  }

  findAlert(id: string) {
    return this.alerts.find((a) => a.id === id);
  }
}
