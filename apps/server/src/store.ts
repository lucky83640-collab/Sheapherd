import { randomUUID } from "node:crypto";
import { DEFAULT_REWARD_CONTEXT, scoreZone, type Alert, type RewardContext, type Incident, type RewardClaim, type StreetGraph, type Zone } from "@sheapherd/core";
import { StreetNetwork } from "./navigation/streets.js";
import { VigilanceGrid } from "./vigilance/grid.js";
import { demoGraph, demoIncidents, demoZones } from "./seed.js";

/**
 * Stockage en mémoire pour démarrer. À remplacer par PostgreSQL + PostGIS
 * (voir docs/ARCHITECTURE.md).
 */
export class Store {
  incidents: Incident[] = [...demoIncidents];
  alerts: Alert[] = [];
  claims: RewardClaim[] = [];
  graph: StreetGraph = demoGraph;
  private zoneShapes = demoZones;
  vigilance = new VigilanceGrid();
  /** Réseau de rues OpenStreetMap (null si data/marseille-rues.json.gz est absent). */
  streets = StreetNetwork.load(this.vigilance, this.incidents);
  /** Abonnements Protection actifs : valeur de démonstration en attendant la facturation. */
  activeSubscribers = 1_000;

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

  zones(now = new Date()): Zone[] {
    return this.zoneShapes.map((z) => scoreZone(z, this.incidents, now));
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
