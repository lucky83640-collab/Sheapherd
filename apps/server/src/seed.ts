import type { Incident, StreetGraph, Zone } from "@sheapherd/core";

/**
 * Données de démonstration (fictives) autour du Vieux-Port de Marseille.
 * À remplacer par de vraies sources : signalements, données ouvertes, OpenStreetMap.
 */
export const demoZones: Omit<Zone, "score" | "dangerLevel" | "incidentCount">[] = [
  {
    id: "z-vieux-port",
    name: "Vieux-Port",
    polygon: [
      { lat: 43.2935, lng: 5.3685 },
      { lat: 43.2935, lng: 5.3775 },
      { lat: 43.2975, lng: 5.3775 },
      { lat: 43.2975, lng: 5.3685 },
    ],
  },
  {
    id: "z-noailles",
    name: "Noailles",
    polygon: [
      { lat: 43.2955, lng: 5.3775 },
      { lat: 43.2955, lng: 5.3845 },
      { lat: 43.2995, lng: 5.3845 },
      { lat: 43.2995, lng: 5.3775 },
    ],
  },
];

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

export const demoIncidents: Incident[] = [
  { id: "i1", reporterId: "r1", position: { lat: 43.297, lng: 5.38 }, category: "vol", severity: 3, reportedAt: daysAgo(5), verified: true },
  { id: "i2", reporterId: "r2", position: { lat: 43.2975, lng: 5.381 }, category: "agression", severity: 4, reportedAt: daysAgo(12), verified: true },
  { id: "i3", reporterId: "r3", position: { lat: 43.298, lng: 5.382 }, category: "harcelement", severity: 3, reportedAt: daysAgo(2), verified: false },
  { id: "i4", reporterId: "r1", position: { lat: 43.296, lng: 5.379 }, category: "pickpocket", severity: 2, reportedAt: daysAgo(30), verified: true },
  { id: "i5", reporterId: "r4", position: { lat: 43.295, lng: 5.372 }, category: "pickpocket", severity: 2, reportedAt: daysAgo(60), verified: true },
  { id: "i6", reporterId: "r5", position: { lat: 43.2978, lng: 5.3815 }, category: "harcelement", severity: 3, reportedAt: daysAgo(8), verified: false },
];

export const demoGraph: StreetGraph = {
  nodes: [
    { id: "n1", position: { lat: 43.2951, lng: 5.3742 } },
    { id: "n2", position: { lat: 43.2965, lng: 5.3765 } },
    { id: "n3", position: { lat: 43.2978, lng: 5.3790 } },
    { id: "n4", position: { lat: 43.2990, lng: 5.3815 } },
    { id: "n5", position: { lat: 43.2970, lng: 5.3810 } },
  ],
  segments: [
    { id: "s1", from: "n1", to: "n2", lengthMeters: 240, footfall: 0.9, cameras: 3, lit: true, dangerLevel: 0 },
    { id: "s2", from: "n2", to: "n3", lengthMeters: 250, footfall: 0.85, cameras: 2, lit: true, dangerLevel: 1 },
    { id: "s3", from: "n3", to: "n4", lengthMeters: 240, footfall: 0.7, cameras: 2, lit: true, dangerLevel: 1 },
    { id: "s4", from: "n2", to: "n5", lengthMeters: 380, footfall: 0.1, cameras: 0, lit: false, dangerLevel: 3 },
    { id: "s5", from: "n5", to: "n4", lengthMeters: 230, footfall: 0.2, cameras: 0, lit: false, dangerLevel: 3 },
  ],
};
