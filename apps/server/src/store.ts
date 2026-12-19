import { randomUUID } from "node:crypto";
import { scoreZone, type Alert, type Incident, type RewardClaim, type StreetGraph, type Zone } from "@sheapherd/core";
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

  zones(now = new Date()): Zone[] {
    return this.zoneShapes.map((z) => scoreZone(z, this.incidents, now));
  }

  addIncident(data: Omit<Incident, "id" | "reportedAt" | "verified">): Incident {
    const incident: Incident = { ...data, id: randomUUID(), reportedAt: new Date().toISOString(), verified: false };
    this.incidents.push(incident);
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
