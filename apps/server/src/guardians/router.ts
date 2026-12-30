import { createHash, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { ALERT_RADIUS_METERS, GUARDIAN_MIN_AGE, RADIUS_CHOICES } from "@sheapherd/core";
import { isExpoToken } from "./push.js";
import { GuardianService, HttpError } from "./service.js";
import { CHARTER, CHARTER_VERSION, LESSONS, passesTraining, publicQuestions } from "./training.js";

const position = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const firstName = z.string().trim().min(1).max(40);
const birthDate = z.string().max(10);
const withPosition = z.object({ position, accuracy: z.number().min(0).nullish().transform((n) => n ?? null) });
const requestId = z.string().regex(/^[\w-]{8,64}$/);
const code = z.string().max(200).optional();
const message = z.object({ text: z.string().trim().min(1).max(500) });
const hour = z.number().int().min(0).max(23);

const availability = z.object({
  available: z.boolean().optional(),
  radiusMeters: z.number().refine((n) => RADIUS_CHOICES.includes(n), "distance invalide").optional(),
  hours: z.object({ start: hour, end: hour }).optional(),
});

const deposit = z.discriminatedUnion("type", [
  z.object({ type: z.literal("video_horodatee"), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({
    type: z.literal("temoin_independant"),
    witness: z.object({ firstName, phone: z.string().trim().regex(/^\+?[0-9 .]{8,20}$/, "numéro invalide") }),
    consent: z.literal(true),
  }),
]);

const testimony = z.object({
  actions: z.array(z.enum(["appel_17", "reste_avec", "raccompagne", "filme"])).max(4),
  text: z.string().trim().min(10).max(3000),
});

const proof = z.object({
  type: z.enum(["attestation_officielle", "video_horodatee", "temoin_independant", "presence_gps"]),
  reference: z.string().min(1).max(200),
  moderatorId: z.string().min(1).max(64),
});

const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.get("authorization") ?? "")?.[1];

function parse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, "Données invalides", { fields: r.error.flatten() });
  return r.data;
}

const sameSecret = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/**
 * API de l'entraide, montée sur /entraide. Tout passe par un jeton remis à l'inscription.
 * `moderationToken` absent : la modération est fermée.
 */
export function guardiansRouter(service: GuardianService, moderationToken?: string) {
  const r = express.Router();
  const me = (req: Request) => service.guardian(service.authenticate(bearer(req), "gardien"));
  const person = (req: Request) => service.authenticate(bearer(req), "personne");
  const personAlert = (req: Request) => service.alertOfPerson(person(req), req.params.id);

  // Rien n'est confirmé avant d'être enregistré : si l'écriture échoue, l'app reçoit une erreur et réessaie.
  r.use((_req, res, next) => {
    const end = res.end;
    res.end = ((...args: unknown[]) => {
      res.end = end;
      try {
        service.flush();
      } catch (error) {
        console.error("Enregistrement de l'entraide impossible :", error);
        res.removeHeader("Content-Length");
        return res.status(500).json({ error: "Enregistrement impossible, réessaie" });
      }
      return (end as (...a: unknown[]) => Response).apply(res, args);
    }) as typeof res.end;
    next();
  });

  /** Dit à l'app principale si l'alerte est proposée, et sous quelle forme. */
  r.get("/statut", (_req, res) => res.json({ alerts: service.acceptsAlerts ? "test" : "ferme", maxMeters: ALERT_RADIUS_METERS, guardianMinAge: GUARDIAN_MIN_AGE, codeRequired: !!service.options.accessCode }));

  // ---- Personne aidée ----
  r.post("/personnes", (req, res) => {
    const body = parse(z.object({ firstName, code }), req.body);
    service.checkAccessCode(body.code);
    res.status(201).json(service.registerPerson(body.firstName));
  });
  r.delete("/compte", (req, res) => {
    service.removePerson(person(req));
    res.status(204).end();
  });
  r.get("/abonnement", (req, res) => res.json(service.subscriptionView(person(req))));
  r.post("/abonnement", (req, res) => {
    const id = person(req);
    res.status(201).json(service.subscribe(id, parse(z.object({ provider: z.enum(["test", "apple", "google"]) }), req.body).provider));
  });
  r.delete("/abonnement", (req, res) => res.json(service.unsubscribe(person(req))));
  r.get("/alertes/droit", (req, res) => res.json(service.permission(person(req))));
  r.post("/alertes", (req, res) => {
    const id = person(req);
    const body = parse(withPosition.extend({ firstName: firstName.optional(), requestId: requestId.optional() }), req.body);
    // Le prénom se donne au moment de l'alerte, alors que le compte peut dater de l'abonnement.
    if (body.firstName) service.renamePerson(id, body.firstName);
    res.status(201).json(service.personView(service.createAlert(id, body.position, body.accuracy, body.requestId)));
  });
  r.post("/alertes/annuler", (req, res) => {
    const id = person(req);
    service.cancelRequest(id, parse(z.object({ requestId }), req.body).requestId);
    const alert = service.latestAlert(id);
    res.json({ alert: alert && service.personView(alert) });
  });
  r.get("/alertes/derniere", (req, res) => {
    const alert = service.latestAlert(person(req));
    res.json({ alert: alert && service.personView(alert) });
  });
  r.get("/alertes/:id", (req, res) => res.json(service.personView(personAlert(req))));
  r.put("/alertes/:id/position", (req, res) => {
    const alert = personAlert(req);
    const { position, accuracy } = parse(withPosition, req.body);
    service.movePerson(alert, position, accuracy);
    res.json(service.personView(alert));
  });
  r.post("/alertes/:id/arreter", (req, res) => {
    const alert = personAlert(req);
    service.cancel(alert);
    res.json(service.personView(alert));
  });
  r.post("/alertes/:id/messages", (req, res) => {
    const alert = personAlert(req);
    service.addMessage(alert, "personne", parse(message, req.body).text);
    res.status(201).json(service.personView(alert));
  });
  r.post("/alertes/:id/confirmer", (req, res) => {
    const alert = personAlert(req);
    service.confirmHelp(alert, parse(z.object({ helped: z.boolean() }), req.body).helped);
    res.json(service.personView(alert));
  });
  r.post("/alertes/:id/plainte", (req, res) => {
    const alert = personAlert(req);
    service.fileComplaint(alert, parse(z.object({ reference: z.string().trim().min(3).max(100) }), req.body).reference);
    res.json(service.personView(alert));
  });

  // ---- Gardien ----
  r.get("/formation", (_req, res) =>
    res.json({ lessons: LESSONS, questions: publicQuestions(), charter: CHARTER, charterVersion: CHARTER_VERSION }),
  );
  r.post("/gardiens", (req, res) => {
    const body = parse(z.object({ firstName, birthDate, code }), req.body);
    service.checkAccessCode(body.code);
    res.status(201).json(service.registerGuardian(body.firstName, body.birthDate));
  });
  r.get("/moi", (req, res) => res.json(service.guardianView(me(req))));
  r.delete("/moi", (req, res) => {
    service.removeGuardian(me(req));
    res.status(204).end();
  });
  r.post("/moi/age", (req, res) => {
    const g = me(req);
    service.declareAge(g, parse(z.object({ birthDate }), req.body).birthDate);
    res.json(service.guardianView(g));
  });
  r.post("/moi/identite", (req, res) => {
    const g = me(req);
    service.requestIdentity(g);
    res.json(service.guardianView(g));
  });
  r.post("/moi/formation", (req, res) => {
    const g = me(req);
    const { answers } = parse(z.object({ answers: z.record(z.number().int()) }), req.body);
    if (!passesTraining(answers)) throw new HttpError(422, "Une réponse n'est pas la bonne. Relis les gestes et réessaie.");
    g.trained = true;
    res.json(service.guardianView(g));
  });
  r.post("/moi/charte", (req, res) => {
    const g = me(req);
    g.charterVersion = parse(z.object({ version: z.literal(CHARTER_VERSION) }), req.body).version;
    res.json(service.guardianView(g));
  });
  r.put("/moi/disponibilite", (req, res) => {
    const g = me(req);
    service.setAvailability(g, parse(availability, req.body));
    res.json(service.guardianView(g));
  });
  r.put("/moi/notifications", (req, res) => {
    const g = me(req);
    service.setPushToken(g, parse(z.object({ token: z.string().refine(isExpoToken, "jeton invalide").nullable() }), req.body).token);
    res.json(service.guardianView(g));
  });
  r.post("/moi/signal", (req, res) => {
    const g = me(req);
    const { position, accuracy } = parse(withPosition, req.body);
    res.json(service.heartbeat(g, position, accuracy));
  });
  /** Au démarrage de l'app, sans envoyer de position. */
  r.get("/moi/etat", (req, res) => {
    const g = me(req);
    service.tick();
    res.json(service.guardianState(g));
  });
  r.get("/moi/aides", (req, res) => res.json(service.history(me(req).id)));

  r.post("/moi/alertes/:id/accepter", (req, res) => res.json(service.accept(me(req), req.params.id)));
  r.post("/moi/alertes/:id/refuser", (req, res) => res.json(service.refuse(me(req), req.params.id)));
  r.post("/moi/alertes/:id/abandonner", (req, res) => {
    const g = me(req);
    service.abandon(g, service.assigned(g, req.params.id));
    res.json(service.guardianState(g));
  });
  r.post("/moi/alertes/:id/terminer", (req, res) => {
    const g = me(req);
    service.finish(service.assigned(g, req.params.id));
    res.json(service.guardianState(g));
  });
  r.post("/moi/alertes/:id/messages", (req, res) => {
    const g = me(req);
    service.addMessage(service.assigned(g, req.params.id), "gardien", parse(message, req.body).text);
    res.status(201).json(service.guardianState(g));
  });
  r.post("/moi/alertes/:id/preuves", (req, res) => {
    const g = me(req);
    const body = parse(deposit, req.body);
    const item = body.type === "video_horodatee" ? { type: body.type, sha256: body.sha256 } : { type: body.type, witness: body.witness };
    res.status(201).json(service.deposit(service.assigned(g, req.params.id), item));
  });
  r.post("/moi/alertes/:id/temoignage", (req, res) => {
    const g = me(req);
    const { actions, text } = parse(testimony, req.body);
    service.testify(service.assigned(g, req.params.id), actions, text);
    res.status(201).json(service.guardianState(g));
  });

  // ---- Modération ----
  const moderator = (req: Request, _res: Response, next: NextFunction) => {
    const token = bearer(req);
    next(!moderationToken || !token || !sameSecret(token, moderationToken) ? new HttpError(403, "Réservé à la modération") : undefined);
  };
  r.get("/moderation", moderator, (_req, res) => res.json(service.moderationQueue()));
  r.post("/moderation/gardiens/:id/identite", moderator, (req, res) => {
    // Une identité ne s'accepte pas sans dire si la pièce confirme l'âge.
    const decision = z.discriminatedUnion("approved", [
      z.object({ approved: z.literal(true), adult: z.boolean() }),
      z.object({ approved: z.literal(false) }),
    ]);
    const body = parse(decision, req.body);
    service.setIdentity(req.params.id, body.approved, body.approved && body.adult);
    res.status(204).end();
  });
  r.post("/moderation/alertes/:id/fautif-retrouve", moderator, (req, res) => {
    service.markOffenderFound(req.params.id);
    res.status(204).end();
  });
  r.post("/moderation/alertes/:id/preuves", moderator, (req, res) => {
    const { type, reference, moderatorId } = parse(proof, req.body);
    service.verifyProof(req.params.id, { type, reference, verifiedBy: moderatorId });
    res.status(204).end();
  });

  // ---- Démonstration ----
  if (service.options.demo) {
    r.post("/demo/alerte", (req, res) => {
      const g = me(req);
      service.simulateAlert(g, parse(z.object({ delaySeconds: z.number().int().min(0).max(60).default(0) }), req.body ?? {}).delaySeconds);
      res.status(201).json(service.guardianState(g));
    });
    r.post("/demo/arrivee", (req, res) => res.json(service.simulateArrival(me(req))));
  }

  r.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!(err instanceof HttpError)) return next(err);
    res.status(err.status).json({ error: err.message, ...err.details });
  });
  return r;
}
