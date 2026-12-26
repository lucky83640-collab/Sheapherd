import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  ALERT_EXPIRY_MS,
  CODE_WORDS,
  DEFAULT_REWARD_CONTEXT,
  FUZZY_RADIUS_METERS,
  GUARDIAN_SILENCE_MS,
  ON_SITE_METERS,
  SELECTION_WINDOW_MS,
  SUBSCRIPTION_PLANS,
  WALK_SPEED_M_PER_MIN,
  alertPermission,
  distanceMeters,
  evaluateClaim,
  fuzzyCenter,
  isWithinHours,
  nearestCandidate,
  parisHour,
  parisMonth,
  type LatLng,
  type Proof,
  type RewardClaim,
} from "@sheapherd/core";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface Person {
  id: string;
  firstName: string;
  /** Personne fictive du mode démonstration. */
  simulated?: boolean;
}

export interface Guardian {
  id: string;
  firstName: string;
  identity: "a_faire" | "en_attente" | "verifiee" | "refusee";
  trained: boolean;
  charterVersion: string | null;
  available: boolean;
  radiusMeters: number;
  hours: { start: number; end: number };
  position: LatLng | null;
}

export type HelpStatus = "ouverte" | "prise_en_charge" | "resolue" | "annulee" | "expiree";

/** Élément déposé par le Gardien. Il ne vaut preuve qu'une fois vérifié par un modérateur. */
export interface Deposit {
  type: "video_horodatee" | "temoin_independant";
  receivedAt: string;
  /** Vidéo : empreinte SHA-256 du fichier, qui reste sur le téléphone. */
  sha256?: string;
  witness?: { firstName: string; phone: string };
}

export interface HelpAlert {
  id: string;
  personId: string;
  createdAt: string;
  status: HelpStatus;
  /** Position exacte : effacée dès que l'alerte est terminée. */
  position: LatLng | null;
  fuzzy: LatLng;
  /** Dernière mise à disposition des Gardiens (création, ou départ du Gardien retenu). */
  openedAt: string;
  candidates: { guardianId: string; at: string }[];
  refusedBy: string[];
  guardianId: string | null;
  codeWord: string | null;
  guardianSeenAt: string | null;
  arrivedAt: string | null;
  leftAt: string | null;
  messages: { from: "gardien" | "personne"; text: string; at: string }[];
  testimony: { actions: string[]; text: string; at: string } | null;
  deposits: Deposit[];
  claim: RewardClaim | null;
  complaintFiled: boolean;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Entraide entre personnes et Gardiens, en mémoire comme le reste du prototype.
 * L'horloge est injectée pour les tests.
 */
export class GuardianService {
  persons = new Map<string, Person>();
  guardians = new Map<string, Guardian>();
  alerts: HelpAlert[] = [];
  private tokens = new Map<string, { kind: "personne" | "gardien"; id: string }>();

  constructor(
    readonly options: { demo: boolean; testAlerts?: boolean; activeSubscribers: () => number; now?: () => Date } = { demo: false, activeSubscribers: () => 0 },
  ) {}

  now() {
    return this.options.now?.() ?? new Date();
  }

  private issueToken(kind: "personne" | "gardien", id: string) {
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(hash(token), { kind, id });
    return token;
  }

  authenticate(token: string | undefined, kind: "personne" | "gardien"): string {
    const owner = token ? this.tokens.get(hash(token)) : undefined;
    if (!owner || owner.kind !== kind) throw new HttpError(401, "Connexion requise");
    return owner.id;
  }

  // ---- Personne aidée ----

  registerPerson(firstName: string) {
    const person: Person = { id: randomUUID(), firstName };
    this.persons.set(person.id, person);
    return { id: person.id, token: this.issueToken("personne", person.id) };
  }

  /** Les alertes ne sont acceptées qu'en essai : rien n'est encore prêt pour une vraie urgence. */
  get acceptsAlerts() {
    return this.options.demo || this.options.testAlerts === true;
  }

  /** Dernière alerte de la personne, pour reprendre après une coupure ou un redémarrage de l'app. */
  latestAlert(personId: string): HelpAlert | null {
    this.tick();
    return this.alerts.filter((a) => a.personId === personId).at(-1) ?? null;
  }

  permission(personId: string) {
    this.tick();
    const past = this.alerts
      .filter((a) => a.personId === personId)
      .map((a) => ({ createdAt: a.createdAt, counted: a.guardianId !== null, complaintFiled: a.complaintFiled }));
    return alertPermission(past, this.now());
  }

  createAlert(personId: string, position: LatLng): HelpAlert {
    if (!this.acceptsAlerts) throw new HttpError(403, "L'alerte aux Gardiens n'est pas encore ouverte. Appelle le 17.");
    const permission = this.permission(personId);
    const active = this.alerts.find((a) => a.personId === personId && isActive(a));
    if (active) {
      this.setPosition(active, position);
      return active;
    }
    if (!permission.allowed) {
      const text =
        permission.reason === "plainte_requise"
          ? "Porte plainte pour ta dernière alerte avant d'en lancer une autre. Le 17 et le 112 restent disponibles."
          : "Tu as déjà utilisé ton alerte de ce mois. Le 17 et le 112 restent disponibles.";
      throw new HttpError(409, text, { reason: permission.reason });
    }
    const alert: HelpAlert = {
      id: randomUUID(),
      personId,
      createdAt: this.now().toISOString(),
      status: "ouverte",
      position,
      fuzzy: fuzzyCenter(position),
      openedAt: this.now().toISOString(),
      candidates: [],
      refusedBy: [],
      guardianId: null,
      codeWord: null,
      guardianSeenAt: null,
      arrivedAt: null,
      leftAt: null,
      messages: [],
      testimony: null,
      deposits: [],
      claim: null,
      complaintFiled: false,
    };
    this.alerts.push(alert);
    return alert;
  }

  alertOfPerson(personId: string, alertId: string): HelpAlert {
    this.tick();
    const alert = this.alerts.find((a) => a.id === alertId && a.personId === personId);
    if (!alert) throw new HttpError(404, "Alerte introuvable");
    return alert;
  }

  personView(alert: HelpAlert) {
    const guardian = isActive(alert) && alert.guardianId ? this.guardians.get(alert.guardianId) : undefined;
    return {
      id: alert.id,
      status: alert.status,
      createdAt: alert.createdAt,
      complaintFiled: alert.complaintFiled,
      guardian: guardian
        ? { firstName: guardian.firstName, position: guardian.position, silentForMs: this.now().getTime() - Date.parse(alert.guardianSeenAt!), arrived: alert.arrivedAt !== null }
        : null,
      codeWord: guardian ? alert.codeWord : null,
      /** Un Gardien est venu et l'aide est terminée : la personne peut confirmer. */
      helped: alert.claim ? { confirmed: alert.claim.victimConfirmed ?? null } : null,
      /** L'alerte compte dans la limite, donc une plainte est attendue avant la suivante. */
      complaintRequired: !isActive(alert) && alert.guardianId !== null && !alert.complaintFiled,
      messages: alert.messages,
    };
  }

  movePerson(alert: HelpAlert, position: LatLng) {
    if (!isActive(alert)) throw new HttpError(409, "Cette alerte est terminée");
    this.setPosition(alert, position);
  }

  /** La zone approximative ne change que si la personne en est sortie : chaque tirage donne un indice de plus. */
  private setPosition(alert: HelpAlert, position: LatLng) {
    alert.position = position;
    if (distanceMeters(position, alert.fuzzy) > FUZZY_RADIUS_METERS) alert.fuzzy = fuzzyCenter(position);
  }

  /** La personne arrête l'alerte. Si le Gardien est déjà venu, son aide reste enregistrée. */
  cancel(alert: HelpAlert) {
    if (!isActive(alert)) return;
    if (alert.arrivedAt) this.finish(alert);
    else this.close(alert, "annulee");
  }

  confirmHelp(alert: HelpAlert, helped: boolean) {
    if (!alert.claim) throw new HttpError(409, "Aucun Gardien n'a terminé cette aide");
    this.updateClaim(alert, { victimConfirmed: helped });
  }

  fileComplaint(alert: HelpAlert, reference: string) {
    alert.complaintFiled = true;
    if (alert.claim) this.updateClaim(alert, { complaintReference: reference });
  }

  // ---- Gardien ----

  registerGuardian(firstName: string) {
    const guardian: Guardian = {
      id: randomUUID(),
      firstName,
      identity: "a_faire",
      trained: false,
      charterVersion: null,
      available: false,
      radiusMeters: 800,
      hours: { start: 0, end: 0 },
      position: null,
    };
    this.guardians.set(guardian.id, guardian);
    return { id: guardian.id, token: this.issueToken("gardien", guardian.id) };
  }

  guardian(id: string): Guardian {
    const g = this.guardians.get(id);
    if (!g) throw new HttpError(401, "Connexion requise");
    return g;
  }

  isReady(g: Guardian) {
    return g.identity === "verifiee" && g.trained && g.charterVersion !== null;
  }

  guardianView(g: Guardian) {
    const { position: _position, ...profile } = g;
    return { ...profile, ready: this.isReady(g), demo: this.options.demo };
  }

  requestIdentity(g: Guardian) {
    if (g.identity === "verifiee") return;
    g.identity = this.options.demo ? "verifiee" : "en_attente";
  }

  setAvailability(g: Guardian, change: Partial<Pick<Guardian, "available" | "radiusMeters" | "hours">>) {
    if (change.available && !this.isReady(g)) throw new HttpError(403, "Termine d'abord les étapes d'inscription");
    Object.assign(g, change);
    // Hors disponibilité, le serveur ne garde pas la position, sauf pendant une aide en cours.
    if (!g.available && !this.activeFor(g.id)) g.position = null;
  }

  private activeFor(guardianId: string) {
    return this.alerts.find((a) => a.guardianId === guardianId && a.status === "prise_en_charge");
  }

  /** Signal régulier de l'app : enregistre la position et renvoie ce que le Gardien doit voir. */
  heartbeat(g: Guardian, position: LatLng) {
    const current = this.activeFor(g.id);
    if (g.available || current) g.position = position;
    if (current) {
      const now = this.now().toISOString();
      current.guardianSeenAt = now;
      if (current.position && distanceMeters(position, current.position) <= ON_SITE_METERS) {
        current.arrivedAt ??= now;
        current.leftAt = now;
      }
    }
    this.tick();
    return this.guardianState(g);
  }

  private canSee(g: Guardian, a: HelpAlert) {
    return (
      a.status === "ouverte" &&
      g.available &&
      this.isReady(g) &&
      g.position !== null &&
      !a.refusedBy.includes(g.id) &&
      isWithinHours(parisHour(this.now()), g.hours) &&
      // Mesuré depuis la zone approximative : répondre depuis plusieurs points ne révèle pas la vraie position.
      distanceMeters(g.position, a.fuzzy) <= g.radiusMeters
    );
  }

  guardianState(g: Guardian) {
    const mine = this.activeFor(g.id);
    if (mine) return { alert: this.selectedView(mine), testimonyDue: null };
    const open = this.alerts
      .filter((a) => this.canSee(g, a))
      .sort((a, b) => distanceMeters(g.position!, a.fuzzy) - distanceMeters(g.position!, b.fuzzy));
    const seen = open.find((a) => a.candidates.some((c) => c.guardianId === g.id)) ?? open[0];
    const due = this.alerts.find((a) => a.guardianId === g.id && a.status === "resolue" && !a.testimony);
    return {
      alert: seen
        ? {
            id: seen.id,
            phase: seen.candidates.some((c) => c.guardianId === g.id) ? ("attente" as const) : ("proposee" as const),
            createdAt: seen.createdAt,
            zone: { center: seen.fuzzy, radiusMeters: FUZZY_RADIUS_METERS },
            minutes: Math.max(1, Math.round((distanceMeters(g.position!, seen.fuzzy) * 1.3) / WALK_SPEED_M_PER_MIN)),
          }
        : null,
      testimonyDue: due ? this.historyView(due) : null,
    };
  }

  private selectedView(a: HelpAlert) {
    return {
      id: a.id,
      phase: a.arrivedAt ? ("sur_place" as const) : ("retenu" as const),
      createdAt: a.createdAt,
      firstName: this.persons.get(a.personId)!.firstName,
      position: a.position!,
      codeWord: a.codeWord!,
      messages: a.messages,
      deposits: publicDeposits(a),
    };
  }

  accept(g: Guardian, alertId: string) {
    this.tick();
    const alert = this.alerts.find((a) => a.id === alertId);
    if (alert?.guardianId === g.id && alert.status === "prise_en_charge") return this.guardianState(g);
    if (!alert || !this.canSee(g, alert)) throw new HttpError(409, "Cette alerte n'est plus disponible");
    if (!alert.candidates.some((c) => c.guardianId === g.id)) {
      alert.candidates.push({ guardianId: g.id, at: this.now().toISOString() });
    }
    return this.guardianState(g);
  }

  refuse(g: Guardian, alertId: string) {
    const alert = this.alerts.find((a) => a.id === alertId && a.status === "ouverte");
    if (alert) {
      alert.candidates = alert.candidates.filter((c) => c.guardianId !== g.id);
      if (!alert.refusedBy.includes(g.id)) alert.refusedBy.push(g.id);
    }
    return this.guardianState(g);
  }

  /** Alerte confiée à ce Gardien, sinon 404 : on ne dit pas si l'alerte existe. */
  assigned(g: Guardian, alertId: string): HelpAlert {
    this.tick();
    const alert = this.alerts.find((a) => a.id === alertId && a.guardianId === g.id);
    if (!alert) throw new HttpError(404, "Alerte introuvable");
    return alert;
  }

  /** Le Gardien renonce : l'alerte repart aussitôt vers les autres. */
  abandon(g: Guardian, alert: HelpAlert) {
    if (alert.status !== "prise_en_charge") throw new HttpError(409, "Cette alerte est terminée");
    alert.refusedBy.push(g.id);
    this.reopen(alert);
    if (!g.available) g.position = null;
  }

  finish(alert: HelpAlert) {
    if (alert.status !== "prise_en_charge") throw new HttpError(409, "Cette alerte est terminée");
    if (!alert.arrivedAt) throw new HttpError(409, "Tu n'es pas encore arrivé sur place");
    this.close(alert, "resolue");
    alert.claim = { id: randomUUID(), alertId: alert.id, guardianId: alert.guardianId!, status: "en_attente_plainte", proofs: [] };
    if (this.persons.get(alert.personId)?.simulated) {
      // Démonstration : la personne fictive confirme et porte plainte, pour montrer le suivi.
      this.fileComplaint(alert, "DEMO");
      this.confirmHelp(alert, true);
    }
  }

  addMessage(alert: HelpAlert, from: "gardien" | "personne", text: string) {
    if (alert.status !== "prise_en_charge") throw new HttpError(409, "La conversation est fermée");
    if (alert.messages.length >= 200) throw new HttpError(429, "Trop de messages");
    alert.messages.push({ from, text, at: this.now().toISOString() });
  }

  deposit(alert: HelpAlert, item: Omit<Deposit, "receivedAt">) {
    // Une preuve se dépose pendant l'aide, ou au plus tard avec le témoignage.
    if (alert.testimony || (alert.status !== "prise_en_charge" && alert.status !== "resolue")) {
      throw new HttpError(409, "Il est trop tard pour ajouter une preuve");
    }
    if (item.type === "video_horodatee" && !alert.arrivedAt) throw new HttpError(409, "Tu n'es pas encore sur place");
    if (alert.deposits.length >= 10) throw new HttpError(429, "Trop de preuves");
    alert.deposits.push({ ...item, receivedAt: this.now().toISOString() });
    return publicDeposits(alert);
  }

  testify(alert: HelpAlert, actions: string[], text: string) {
    if (alert.status !== "resolue") throw new HttpError(409, "L'aide n'est pas terminée");
    if (alert.testimony) throw new HttpError(409, "Ton témoignage est déjà envoyé");
    alert.testimony = { actions, text, at: this.now().toISOString() };
  }

  history(guardianId: string) {
    return this.alerts.filter((a) => a.guardianId === guardianId && a.claim).map((a) => this.historyView(a)).reverse();
  }

  private historyView(a: HelpAlert) {
    const c = a.claim!;
    return {
      alertId: a.id,
      date: a.createdAt,
      firstName: this.persons.get(a.personId)?.firstName ?? null,
      onSite: a.arrivedAt ? { from: a.arrivedAt, to: a.leftAt! } : null,
      deposits: publicDeposits(a),
      testimonySent: a.testimony !== null,
      claim: {
        status: c.status,
        reason: c.reason ?? null,
        victimConfirmed: c.victimConfirmed ?? null,
        complaintFiled: a.complaintFiled,
        offenderFound: c.offenderIdentified ?? false,
        proofsVerified: c.status === "eligible" || c.status === "payee",
        amountCents: c.amountCents ?? null,
      },
    };
  }

  removeGuardian(g: Guardian) {
    const current = this.activeFor(g.id);
    if (current) this.abandon(g, current);
    this.guardians.delete(g.id);
    for (const [key, owner] of this.tokens) if (owner.id === g.id) this.tokens.delete(key);
    for (const a of this.alerts) a.candidates = a.candidates.filter((c) => c.guardianId !== g.id);
  }

  // ---- Modération ----

  setIdentity(guardianId: string, approved: boolean) {
    const g = this.guardians.get(guardianId);
    if (!g) throw new HttpError(404, "Gardien introuvable");
    g.identity = approved ? "verifiee" : "refusee";
    if (!approved) this.setAvailability(g, { available: false });
  }

  markOffenderFound(alertId: string) {
    this.updateClaim(this.withClaim(alertId), { offenderIdentified: true });
  }

  verifyProof(alertId: string, proof: Omit<Proof, "verifiedAt">) {
    const alert = this.withClaim(alertId);
    this.updateClaim(alert, { proofs: [...(alert.claim!.proofs ?? []), { ...proof, verifiedAt: this.now().toISOString() }] });
  }

  private withClaim(alertId: string) {
    const alert = this.alerts.find((a) => a.id === alertId && a.claim);
    if (!alert) throw new HttpError(404, "Demande introuvable");
    return alert;
  }

  private updateClaim(alert: HelpAlert, change: Partial<RewardClaim>) {
    const awarded = this.alerts.flatMap((a) => (a.claim && (a.claim.status === "eligible" || a.claim.status === "payee") ? [a.claim] : []));
    const month = parisMonth(this.now());
    const claim = { ...alert.claim!, ...change };
    // Une demande déjà éligible ne se recalcule pas : son montant est fixé.
    if (claim.status === "eligible") {
      alert.claim = claim;
      return;
    }
    alert.claim = evaluateClaim(
      claim,
      { id: alert.id, userId: alert.personId, createdAt: alert.createdAt, status: "resolue", responderIds: [claim.guardianId] },
      {
        ...DEFAULT_REWARD_CONTEXT,
        activeSubscribers: this.options.activeSubscribers(),
        subscriptionPriceCents: SUBSCRIPTION_PLANS.find((p) => p.id === "protection")!.priceCentsPerMonth,
        alreadyAwardedCents: awarded
          .filter((c) => c.awardedAt && parisMonth(new Date(c.awardedAt)) === month)
          .reduce((sum, c) => sum + (c.amountCents ?? 0), 0),
        guardianPastRewards: awarded.filter((c) => c.guardianId === claim.guardianId).length,
      },
    );
  }

  moderationQueue() {
    return {
      identities: [...this.guardians.values()].filter((g) => g.identity === "en_attente").map((g) => ({ id: g.id, firstName: g.firstName })),
      claims: this.alerts
        .filter((a) => a.claim)
        .map((a) => ({ alertId: a.id, onSite: a.arrivedAt && { from: a.arrivedAt, to: a.leftAt }, deposits: a.deposits, testimony: a.testimony, claim: a.claim })),
    };
  }

  // ---- Démonstration ----

  /** Alerte fictive près du Gardien, pour essayer l'app sans personne en danger. */
  simulateAlert(g: Guardian) {
    if (!g.position || !g.available) throw new HttpError(409, "Mets-toi d'abord disponible");
    const { id } = this.registerPerson("Inès");
    this.persons.get(id)!.simulated = true;
    return this.createAlert(id, { lat: g.position.lat + 0.0026, lng: g.position.lng + 0.0022 });
  }

  /** Place le Gardien sur le lieu de l'alerte fictive. */
  simulateArrival(g: Guardian) {
    const alert = this.activeFor(g.id);
    if (!alert) throw new HttpError(409, "Aucune alerte en cours");
    return this.heartbeat(g, alert.position!);
  }

  // ---- Avancement dans le temps ----

  /** Appelé à chaque lecture : retient un Gardien, remplace un Gardien muet, ferme les alertes oubliées. */
  tick() {
    const now = this.now().getTime();
    for (const a of this.alerts) {
      if (a.status === "prise_en_charge" && !a.arrivedAt && now - Date.parse(a.guardianSeenAt!) > GUARDIAN_SILENCE_MS) {
        a.refusedBy.push(a.guardianId!);
        this.reopen(a);
      }
      if (a.status !== "ouverte") continue;
      if (now - Date.parse(a.openedAt) > ALERT_EXPIRY_MS && a.candidates.length === 0) {
        this.close(a, "expiree");
        continue;
      }
      if (a.candidates.length === 0 || now - Date.parse(a.candidates[0].at) < SELECTION_WINDOW_MS) continue;
      const free = a.candidates.flatMap((c) => {
        const g = this.guardians.get(c.guardianId);
        return g?.available && g.position && this.isReady(g) && !this.activeFor(g.id) ? [{ guardianId: g.id, position: g.position }] : [];
      });
      const chosen = nearestCandidate(free, a.position!);
      a.candidates = [];
      if (!chosen) continue;
      a.guardianId = chosen.guardianId;
      a.status = "prise_en_charge";
      a.codeWord = CODE_WORDS[randomInt(CODE_WORDS.length)];
      a.guardianSeenAt = this.now().toISOString();
    }
  }

  private reopen(a: HelpAlert) {
    Object.assign(a, { status: "ouverte", guardianId: null, codeWord: null, guardianSeenAt: null, arrivedAt: null, leftAt: null, candidates: [], messages: [], deposits: [] });
    a.openedAt = this.now().toISOString();
  }

  private close(a: HelpAlert, status: HelpStatus) {
    const g = a.guardianId ? this.guardians.get(a.guardianId) : undefined;
    a.status = status;
    a.position = null;
    a.messages = [];
    a.candidates = [];
    if (g && !g.available) g.position = null;
  }
}

const isActive = (a: HelpAlert) => a.status === "ouverte" || a.status === "prise_en_charge";

/** Sans les coordonnées du témoin, réservées à la modération. */
const publicDeposits = (a: HelpAlert) => a.deposits.map((d) => ({ type: d.type, receivedAt: d.receivedAt }));
