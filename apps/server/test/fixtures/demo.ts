import type { Incident } from "@sheapherd/core";

/**
 * Signalements FICTIFS, réservés aux tests : trois personnes distinctes dans une même cellule de Noailles.
 * Ne jamais les charger dans le serveur : ils changeraient les niveaux et les trajets réels de ce quartier.
 */
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

export const demoIncidents: Incident[] = [
  { id: "i1", reporterId: "r1", position: { lat: 43.297, lng: 5.38 }, category: "vol", severity: 3, reportedAt: daysAgo(5), verified: true },
  { id: "i2", reporterId: "r2", position: { lat: 43.2975, lng: 5.381 }, category: "agression", severity: 4, reportedAt: daysAgo(12), verified: true },
  { id: "i3", reporterId: "r3", position: { lat: 43.298, lng: 5.382 }, category: "harcelement", severity: 3, reportedAt: daysAgo(2), verified: false },
  { id: "i4", reporterId: "r1", position: { lat: 43.296, lng: 5.379 }, category: "pickpocket", severity: 2, reportedAt: daysAgo(30), verified: true },
  { id: "i5", reporterId: "r4", position: { lat: 43.295, lng: 5.372 }, category: "pickpocket", severity: 2, reportedAt: daysAgo(60), verified: true },
  { id: "i6", reporterId: "r5", position: { lat: 43.2978, lng: 5.3815 }, category: "harcelement", severity: 3, reportedAt: daysAgo(8), verified: false },
];
