import cors from "cors";
import express, { type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { DANGER_LABELS, SUBSCRIPTION_PLANS, evaluateClaim, planRoutes, safestRoute, zoneAt } from "@sheapherd/core";
import { guardiansRouter } from "./guardians/router.js";
import { GuardianService } from "./guardians/service.js";
import { Store } from "./store.js";

const latLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

const incidentInput = z.object({
  position: latLng,
  category: z.enum(["vol", "agression", "harcelement", "pickpocket", "eclairage_defaillant", "autre"]),
  severity: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  /** Identifiant pseudonyme de l'appareil, pour compter les signalants distincts. */
  reporterId: z.string().min(1).max(64).optional(),
});

const bboxInput = z
  .object({
    south: z.coerce.number().min(-90).max(90),
    west: z.coerce.number().min(-180).max(180),
    north: z.coerce.number().min(-90).max(90),
    east: z.coerce.number().min(-180).max(180),
  })
  .refine((b) => b.north > b.south && b.east > b.west, "rectangle invalide");

/** « lat,lng » → { lat, lng } */
const latLngParam = z
  .string()
  .transform((s) => s.split(",").map(Number))
  .pipe(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]))
  .transform(([lat, lng]) => ({ lat, lng }));

/** Distance maximale entre le point demandé et la rue la plus proche. */
const MAX_SNAP_METERS = 300;

const claimInput = z.object({
  guardianId: z.string().min(1),
  complaintReference: z.string().min(1).optional(),
  victimConfirmed: z.boolean().optional(),
});

const proofInput = z.object({
  type: z.enum(["attestation_officielle", "video_horodatee", "temoin_independant", "presence_gps"]),
  reference: z.string().min(1),
  moderatorId: z.string().min(1),
});

export interface AppOptions {
  /** Entraide : identités validées d'office et alertes fictives. Jamais sur un serveur public. */
  demo?: boolean;
  /** Jeton de la modération de l'entraide. Absent : modération fermée. */
  moderationToken?: string;
  guardians?: GuardianService;
}

export function createApp(store = new Store(), options: AppOptions = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/health", (_req, res) => res.json({ ok: true }));

  // Zones et niveau de danger
  app.get("/zones", (_req, res) => {
    res.json(store.zones().map((z) => ({ ...z, label: DANGER_LABELS[z.dangerLevel] })));
  });

  app.get("/zones/at", (req, res) => {
    const parsed = latLng.safeParse({ lat: Number(req.query.lat), lng: Number(req.query.lng) });
    if (!parsed.success) return res.status(400).json({ error: "lat et lng requis" });
    const zone = zoneAt(parsed.data, store.zones());
    res.json(zone ? { ...zone, label: DANGER_LABELS[zone.dangerLevel] } : { dangerLevel: 0, label: DANGER_LABELS[0] });
  });

  // Niveaux de vigilance sur la grille H3 (cellules dans le rectangle visible)
  app.get("/vigilance", (req, res) => {
    const bbox = bboxInput.safeParse(req.query);
    if (!bbox.success) return res.status(400).json({ error: "south, west, north et east requis" });
    const night = req.query.night === "true";
    const { cells, truncated } = store.vigilance.query(bbox.data, store.incidents, night);
    res.json({
      city: store.vigilance.city.city,
      night,
      demo: store.vigilance.sources.some((s) => s.demo),
      sources: store.vigilance.sources,
      truncated,
      cells,
    });
  });

  // Signalements
  app.get("/incidents", (_req, res) => res.json(store.incidents));
  app.post("/incidents", (req, res) => {
    const parsed = incidentInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    res.status(201).json(store.addIncident(parsed.data));
  });

  // Itinéraire sûr
  app.get("/route", (req, res) => {
    const { from, to, night } = req.query;
    if (typeof from !== "string" || typeof to !== "string") {
      return res.status(400).json({ error: "from et to requis (identifiants de nœuds)" });
    }
    const route = safestRoute(store.graph, from, to, { night: night === "true" });
    if (!route) return res.status(404).json({ error: "Aucun itinéraire trouvé" });
    const positions = route.nodeIds.map((id) => store.graph.nodes.find((n) => n.id === id)!.position);
    res.json({ ...route, positions });
  });

  // Itinéraires piétons sur le vrai réseau de rues (OpenStreetMap) : rapide, équilibré, recommandé
  app.get("/itineraires", (req, res) => {
    const streets = store.streets;
    if (!streets) return res.status(503).json({ error: "Réseau de rues non importé" });
    const from = latLngParam.safeParse(req.query.from);
    const to = latLngParam.safeParse(req.query.to);
    if (!from.success || !to.success) return res.status(400).json({ error: "from et to requis au format lat,lng" });
    const a = streets.nearest(from.data);
    const b = streets.nearest(to.data);
    if (a.distance > MAX_SNAP_METERS) return res.status(422).json({ error: "Départ trop loin d'une rue de Marseille" });
    if (b.distance > MAX_SNAP_METERS) return res.status(422).json({ error: "Arrivée trop loin d'une rue de Marseille" });
    const night = req.query.night === "true";
    const routes = planRoutes(streets.graph, from.data, to.data, night, (_g, p) => streets.nearest(p));
    if (routes.length === 0) return res.status(404).json({ error: "Aucun itinéraire trouvé" });
    res.json({
      night,
      attribution: streets.attribution,
      routes: routes.map(({ edges: _edges, ...r }) => r),
    });
  });

  app.get("/graph", (_req, res) => res.json(store.graph));

  // Abonnements
  app.get("/plans", (_req, res) => res.json(SUBSCRIPTION_PLANS));

  // Alertes SOS
  app.post("/alerts", (req, res) => {
    const userId = z.string().min(1).safeParse(req.body?.userId);
    if (!userId.success) return res.status(400).json({ error: "userId requis" });
    res.status(201).json(store.createAlert(userId.data));
  });

  app.post("/alerts/:id/respond", (req: Request, res: Response) => {
    const alert = store.findAlert(req.params.id);
    if (!alert) return res.status(404).json({ error: "Alerte introuvable" });
    const guardianId = z.string().min(1).safeParse(req.body?.guardianId);
    if (!guardianId.success) return res.status(400).json({ error: "guardianId requis" });
    if (!alert.responderIds.includes(guardianId.data)) alert.responderIds.push(guardianId.data);
    alert.status = "prise_en_charge";
    res.json(alert);
  });

  app.post("/alerts/:id/resolve", (req, res) => {
    const alert = store.findAlert(req.params.id);
    if (!alert) return res.status(404).json({ error: "Alerte introuvable" });
    alert.status = "resolue";
    res.json(alert);
  });

  // Récompenses des Gardiens
  app.post("/alerts/:id/claims", (req, res) => {
    const alert = store.findAlert(req.params.id);
    if (!alert) return res.status(404).json({ error: "Alerte introuvable" });
    const parsed = claimInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const claim = evaluateClaim(
      { id: randomUUID(), alertId: alert.id, status: "en_attente_plainte", ...parsed.data },
      alert,
      store.rewardContext(parsed.data.guardianId),
    );
    store.claims.push(claim);
    res.status(201).json(claim);
  });

  /** Réservé à la modération : confirme que l'auteur a été retrouvé. */
  app.post("/claims/:id/offender-identified", (req, res) => {
    const idx = store.claims.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Demande introuvable" });
    const alert = store.findAlert(store.claims[idx].alertId)!;
    const claim = store.claims[idx];
    store.claims[idx] = evaluateClaim({ ...claim, offenderIdentified: true }, alert, store.rewardContext(claim.guardianId));
    res.json(store.claims[idx]);
  });

  /**
   * Réservé à la modération : enregistre une preuve vérifiée de l'intervention.
   * Aucune récompense sans preuve incontestable (voir hasUndeniableProof).
   * TODO : authentification des modérateurs avant toute mise en production.
   */
  app.post("/claims/:id/proofs", (req, res) => {
    const idx = store.claims.findIndex((c) => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: "Demande introuvable" });
    const parsed = proofInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const claim = store.claims[idx];
    const alert = store.findAlert(claim.alertId)!;
    const proof = {
      type: parsed.data.type,
      reference: parsed.data.reference,
      verifiedBy: parsed.data.moderatorId,
      verifiedAt: new Date().toISOString(),
    };
    store.claims[idx] = evaluateClaim(
      { ...claim, proofs: [...(claim.proofs ?? []), proof] },
      alert,
      store.rewardContext(claim.guardianId),
    );
    res.json(store.claims[idx]);
  });

  // Entraide : alertes aux Gardiens et app des Gardiens
  const guardians =
    options.guardians ?? new GuardianService({ demo: options.demo ?? false, activeSubscribers: () => store.activeSubscribers });
  app.use("/entraide", guardiansRouter(guardians, options.moderationToken));

  return app;
}
