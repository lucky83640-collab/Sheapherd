import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  ALERT_EXPIRY_MS,
  ALERT_RADIUS_METERS,
  CODE_WORDS,
  CONTACT_COUNT,
  CONTACT_WAIT_MS,
  DEFAULT_REWARD_CONTEXT,
  FUZZY_RADIUS_METERS,
  GUARDIAN_MIN_AGE,
  GUARDIAN_SILENCE_MS,
  ON_SITE_METERS,
  POSITION_MAX_AGE_MS,
  RADIUS_CHOICES,
  SELECTION_WINDOW_MS,
  SUBSCRIPTION_PLANS,
  WALK_SPEED_M_PER_MIN,
  ageOn,
  alertPermission,
  distanceMeters,
  evaluateClaim,
  fuzzyCenter,
  isSubscribed,
  isWithinHours,
  isWithinReach,
  nearestCandidate,
  parisHour,
  parisMonth,
  periodEnd,
  type LatLng,
  type Proof,
  type RewardClaim,
  type Subscription,
} from "@sheapherd/core";
import type { Push, PushSender } from "./push.js";
import type { Storage, StoredRecord } from "./storage.js";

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
  subscription: Subscription | null;
  /** Demandes d'alerte annulées par l'app sans savoir si elles étaient arrivées : elles ne partiront plus. */
  cancelledRequests?: string[];
}

export interface Guardian {
  id: string;
  firstName: string;
  identity: "a_faire" | "en_attente" | "verifiee" | "refusee";
  /**
   * Âge minimum : déclaré par la personne, puis confirmé avec sa pièce d'identité.
   * La date de naissance n'est jamais enregistrée.
   */
  age: "a_declarer" | "declare" | "verifie";
  trained: boolean;
  charterVersion: string | null;
  available: boolean;
  radiusMeters: number;
  hours: { start: number; end: number };
  position: LatLng | null;
  positionAt: string | null;
  /** Précision annoncée par le téléphone, en mètres. */
  accuracy: number | null;
  /** Adresse de notification du téléphone. Absente : le Gardien n'est prévenu que dans l'app ouverte. */
  pushToken: string | null;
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
  /** Numéro choisi par l'app : le même envoi répété ne crée qu'une alerte. */
  requestId?: string;
  personId: string;
  createdAt: string;
  status: HelpStatus;
  /** Position exacte : effacée dès que l'alerte est terminée. */
  position: LatLng | null;
  accuracy: number | null;
  /** Dernière position reçue de la personne. */
  positionAt?: string;
  /** Le dernier Gardien retenu a renoncé ou ne répond plus. */
  guardianLeft?: boolean;
  /** Zone approximative : effacée elle aussi à la fin. */
  fuzzy: LatLng | null;
  /** Dernière mise à disposition des Gardiens (création, ou départ du Gardien retenu). */
  openedAt: string;
  candidates: { guardianId: string; at: string }[];
  refusedBy: string[];
  /** Gardiens contactés, dans l'ordre. */
  offers: { guardianId: string; at: string }[];
  /** Dernier contrôle de distance de chaque Gardien. */
  checks: Record<string, { from: LatLng; to: LatLng; reach: number; count: number; inReach: boolean }>;
  guardianId: string | null;
  codeWord: string | null;
  guardianSeenAt: string | null;
  arrivedAt: string | null;
  /** Temps d'arrivée montré à la personne, en minutes entières. */
  eta: { minutes: number; at: string } | null;
  leftAt: string | null;
  messages: { from: "gardien" | "personne"; text: string; at: string }[];
  testimony: { actions: string[]; text: string; at: string } | null;
  deposits: Deposit[];
  claim: RewardClaim | null;
  complaintFiled: boolean;
}

/** Une alerte restée sans Gardien n'a plus d'utilité après ce délai : elle est effacée. */
const UNANSWERED_RETENTION_MS = 62 * 24 * 60 * 60_000;
/** Tant que l'entraide est en essai, chaque notification le dit. */
const TEST_PREFIX = "TEST · ";
const MAX_PUSH_ATTEMPTS = 5;
/**
 * La distance se mesure depuis la vraie position : à cette échelle, la zone approximative serait trop imprécise.
 * Répondre depuis beaucoup d'endroits permettrait alors de retrouver la personne. Un Gardien écarté n'est donc
 * contrôlé à nouveau que si quelqu'un s'est déplacé, et un nombre limité de fois.
 */
const RECHECK_METERS = 40;
const MAX_CHECKS = 12;
/** Au-delà de cette distance de la zone approximative, rien n'est proposé, et une alerte déjà proposée disparaît. */
const LEFT_METERS = ALERT_RADIUS_METERS + 2 * FUZZY_RADIUS_METERS;
/** Délai au bout duquel on dit à la personne que personne ne répond. */
const NO_ANSWER_MS = 60_000;
/** Sans notifications, seule une app ouverte reçoit l'alerte : elle donne signe de vie toutes les 5 s. */
const APP_OPEN_MS = 30_000;
/** Codes d'essai faux acceptés avant de bloquer les inscriptions, et durée de ce comptage. */
const MAX_WRONG_CODES = 20;
const WRONG_CODE_WINDOW_MS = 10 * 60_000;
/** Le temps d'arrivée ne change qu'une fois par minute : plus souvent, il aiderait à situer le Gardien. */
const ETA_REFRESH_MS = 60_000;

export interface ServiceOptions {
  demo: boolean;
  testAlerts?: boolean;
  /** Code demandé à l'inscription. Il réserve les essais aux personnes prévenues. */
  accessCode?: string;
  activeSubscribers: () => number;
  now?: () => Date;
  /** Absent : tout reste en mémoire et s'efface à l'arrêt du serveur. */
  storage?: Storage;
  /** Absent : aucune notification, les Gardiens doivent garder l'app ouverte. */
  push?: PushSender;
}

type TokenOwner = { kind: "personne" | "gardien"; id: string };

interface PendingPush {
  guardianId: string;
  message: Omit<Push, "token">;
  attempts: number;
  notBefore: number;
  /** Revérifié juste avant l'envoi : une nouvelle périmée ne part pas. */
  stillTrue: () => boolean;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Entraide entre personnes et Gardiens. L'état vit en mémoire et `flush` l'enregistre dans `storage`.
 * L'horloge est injectée pour les tests.
 */
export class GuardianService {
  persons = new Map<string, Person>();
  guardians = new Map<string, Guardian>();
  alerts: HelpAlert[] = [];
  private tokens = new Map<string, TokenOwner>();
  private outbox: PendingPush[] = [];
  private sending = false;
  private wrongCodes = { since: 0, count: 0 };
  /** Pendant une panne du serveur, le silence d'un Gardien n'est pas de son fait. */
  private readonly startedAt: number;
  /** Alertes fictives à venir, par Gardien. */
  private planned = new Map<string, number>();

  constructor(
    readonly options: ServiceOptions = { demo: false, activeSubscribers: () => 0 },
  ) {
    this.startedAt = this.now().getTime();
    for (const { kind, id, value } of options.storage?.load() ?? []) {
      if (kind === "personne") this.persons.set(id, value as Person);
      else if (kind === "gardien") {
        const g = value as Guardian;
        // Inscrit avant la limite d'âge : en pause jusqu'à ce que son âge soit déclaré.
        this.guardians.set(id, g.age ? g : { ...g, age: "a_declarer", available: false });
      }
      else if (kind === "jeton") this.tokens.set(id, value as TokenOwner);
      else {
        const alert = value as HelpAlert;
        // Les notifications en attente sont perdues à l'arrêt : mieux vaut contacter deux fois que pas du tout.
        this.alerts.push({ ...alert, checks: {}, offers: alert.candidates.length > 0 ? (alert.offers ?? []) : [] });
      }
    }
    this.alerts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const a of this.alerts) {
      if (a.status !== "prise_en_charge" || a.arrivedAt) continue;
      if (this.startedAt - Date.parse(a.guardianSeenAt!) > ALERT_EXPIRY_MS) {
        // Trop vieille pour envoyer quelqu'un. Personne n'est venu : elle ne compte pas.
        this.close(a, "expiree");
        a.guardianId = null;
      } else this.notifyRetained(a);
    }
  }

  /** Enregistre ce qui a changé. À appeler avant de répondre : une inscription confirmée ne doit pas se perdre. */
  flush() {
    if (!this.options.storage) return;
    const records: StoredRecord[] = [
      ...[...this.persons].map(([id, value]) => ({ kind: "personne" as const, id, value })),
      ...[...this.guardians].map(([id, value]) => ({ kind: "gardien" as const, id, value })),
      ...this.alerts.map((value) => ({ kind: "alerte" as const, id: value.id, value })),
      ...[...this.tokens].map(([id, value]) => ({ kind: "jeton" as const, id, value })),
    ];
    this.options.storage.save(records);
  }

  now() {
    return this.options.now?.() ?? new Date();
  }

  private issueToken(kind: "personne" | "gardien", id: string) {
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(hash(token), { kind, id });
    return token;
  }

  private revokeTokens(id: string) {
    for (const [key, owner] of this.tokens) if (owner.id === id) this.tokens.delete(key);
  }

  authenticate(token: string | undefined, kind: "personne" | "gardien"): string {
    const owner = token ? this.tokens.get(hash(token)) : undefined;
    if (!owner || owner.kind !== kind) throw new HttpError(401, "Connexion requise");
    return owner.id;
  }

  checkAccessCode(given: string | undefined) {
    const { accessCode } = this.options;
    if (!accessCode) return;
    const now = this.now().getTime();
    if (now - this.wrongCodes.since >= WRONG_CODE_WINDOW_MS) this.wrongCodes = { since: now, count: 0 };
    if (this.wrongCodes.count >= MAX_WRONG_CODES) throw new HttpError(429, "Trop de codes incorrects. Réessaie dans 10 minutes.");
    // Comparer les empreintes : la durée ne dit rien du code.
    if (given && timingSafeEqual(Buffer.from(hash(given.trim())), Buffer.from(hash(accessCode)))) return;
    this.wrongCodes.count++;
    throw new HttpError(403, "Code d'essai incorrect", { reason: "code_invalide" });
  }

  // ---- Personne aidée ----

  registerPerson(firstName: string) {
    const person: Person = { id: randomUUID(), firstName, subscription: null };
    this.persons.set(person.id, person);
    return { id: person.id, token: this.issueToken("personne", person.id) };
  }

  /** Les alertes ne sont acceptées qu'en essai : rien n'est encore prêt pour une vraie urgence. */
  get acceptsAlerts() {
    return this.options.demo || this.options.testAlerts === true;
  }

  private person(id: string): Person {
    const person = this.persons.get(id);
    if (!person) throw new HttpError(401, "Connexion requise");
    return person;
  }

  renamePerson(id: string, firstName: string) {
    this.person(id).firstName = firstName;
  }

  /** Efface le compte. Une alerte où un Gardien est venu reste, sans le prénom : elle porte son témoignage. */
  removePerson(personId: string) {
    this.tick();
    if (this.alerts.some((a) => a.personId === personId && isActive(a))) throw new HttpError(409, "Arrête d'abord l'alerte en cours");
    this.alerts = this.alerts.filter((a) => a.personId !== personId || a.claim);
    this.persons.delete(personId);
    this.revokeTokens(personId);
  }

  // ---- Abonnement ----

  subscriptionView(personId: string) {
    const s = this.person(personId).subscription;
    const active = isSubscribed(s, this.now());
    return { active, provider: active ? s!.provider : null, endsAt: active ? s!.endsAt : null, alert: this.permission(personId) };
  }

  /**
   * Seul l'abonnement d'essai existe. Pour un vrai paiement, le serveur devra vérifier l'achat
   * auprès d'Apple ou de Google avant d'écrire l'abonnement : l'app ne peut pas être crue sur parole.
   */
  subscribe(personId: string, provider: Subscription["provider"]) {
    const person = this.person(personId);
    if (provider !== "test") throw new HttpError(501, "Le paiement n'est pas encore disponible");
    if (!this.acceptsAlerts) throw new HttpError(403, "L'abonnement n'est pas encore ouvert");
    if (isSubscribed(person.subscription, this.now())) person.subscription!.endsAt = null;
    else person.subscription = { provider, startedAt: this.now().toISOString(), endsAt: null };
    return this.subscriptionView(personId);
  }

  /** Arrête le renouvellement : le mois commencé reste utilisable. */
  unsubscribe(personId: string) {
    const s = this.person(personId).subscription;
    if (s && s.endsAt === null) s.endsAt = periodEnd(s.startedAt, this.now()).toISOString();
    return this.subscriptionView(personId);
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
    return alertPermission(past, this.now(), isSubscribed(this.persons.get(personId)?.subscription, this.now()));
  }

  createAlert(personId: string, position: LatLng, accuracy: number | null = null, requestId?: string): HelpAlert {
    if (!this.acceptsAlerts) throw new HttpError(403, "L'alerte aux Gardiens n'est pas encore ouverte. Appelle le 17.");
    const permission = this.permission(personId);
    if (requestId) {
      if (this.person(personId).cancelledRequests?.includes(requestId)) throw new HttpError(409, "Cette alerte a été annulée", { reason: "annulee" });
      const known = this.alerts.find((a) => a.personId === personId && a.requestId === requestId);
      if (known) {
        if (isActive(known)) this.setPosition(known, position, accuracy);
        return known;
      }
    }
    const active = this.alerts.find((a) => a.personId === personId && isActive(a));
    if (active) {
      this.setPosition(active, position, accuracy);
      return active;
    }
    if (!permission.allowed) {
      throw new HttpError(409, `${REFUSALS[permission.reason]} Le 17 et le 112 restent disponibles.`, { reason: permission.reason });
    }
    const alert: HelpAlert = {
      id: randomUUID(),
      requestId,
      personId,
      createdAt: this.now().toISOString(),
      status: "ouverte",
      position,
      accuracy,
      positionAt: this.now().toISOString(),
      fuzzy: fuzzyCenter(position),
      openedAt: this.now().toISOString(),
      candidates: [],
      refusedBy: [],
      offers: [],
      checks: {},
      guardianId: null,
      codeWord: null,
      guardianSeenAt: null,
      arrivedAt: null,
      eta: null,
      leftAt: null,
      messages: [],
      testimony: null,
      deposits: [],
      claim: null,
      complaintFiled: false,
    };
    this.alerts.push(alert);
    this.contactNearest(alert);
    return alert;
  }

  /** Annule une demande dont l'app n'a pas reçu la réponse, qu'elle soit déjà arrivée ou encore en chemin. */
  cancelRequest(personId: string, requestId: string) {
    const person = this.person(personId);
    this.tick();
    const alert = this.alerts.find((a) => a.personId === personId && a.requestId === requestId);
    if (alert) this.cancel(alert);
    else if (!person.cancelledRequests?.includes(requestId)) person.cancelledRequests = [...(person.cancelledRequests ?? []), requestId].slice(-20);
  }

  alertOfPerson(personId: string, alertId: string): HelpAlert {
    this.tick();
    const alert = this.alerts.find((a) => a.id === alertId && a.personId === personId);
    if (!alert) throw new HttpError(404, "Alerte introuvable");
    return alert;
  }

  /**
   * Règle d'Antoine : personne ne voit la position d'un Gardien, même après son accord.
   * Ni coordonnées, ni distance : seulement un prénom et des minutes entières.
   */
  private etaMinutes(alert: HelpAlert, g: Guardian): number | null {
    if (alert.arrivedAt) return null;
    const now = this.now();
    if (g.position && alert.position && (!alert.eta || now.getTime() - Date.parse(alert.eta.at) >= ETA_REFRESH_MS)) {
      const meters = distanceMeters(g.position, alert.position) * 1.3; // détour moyen par les rues
      alert.eta = { minutes: Math.max(1, Math.ceil(meters / WALK_SPEED_M_PER_MIN)), at: now.toISOString() };
    }
    return alert.eta?.minutes ?? null;
  }

  personView(alert: HelpAlert) {
    const guardian = isActive(alert) && alert.guardianId ? this.guardians.get(alert.guardianId) : undefined;
    return {
      id: alert.id,
      status: alert.status,
      createdAt: alert.createdAt,
      complaintFiled: alert.complaintFiled,
      noAnswer: this.noAnswer(alert),
      guardianLeft: alert.status === "ouverte" && alert.guardianLeft === true,
      guardian: guardian
        ? { firstName: guardian.firstName, minutes: this.etaMinutes(alert, guardian), silentForMs: this.now().getTime() - Date.parse(alert.guardianSeenAt!), arrived: alert.arrivedAt !== null }
        : null,
      codeWord: guardian ? alert.codeWord : null,
      /** Un Gardien est venu et l'aide est terminée : la personne peut confirmer. */
      helped: alert.claim ? { confirmed: alert.claim.victimConfirmed ?? null } : null,
      /** L'alerte compte dans la limite, donc une plainte est attendue avant la suivante. */
      complaintRequired: !isActive(alert) && alert.guardianId !== null && !alert.complaintFiled,
      messages: alert.messages,
    };
  }

  /**
   * Personne n'a accepté : la personne doit le savoir sans attendre la fin de l'alerte.
   * Le délai est le même qu'il y ait un Gardien à portée ou non : l'inverse dirait où sont les Gardiens.
   */
  private noAnswer(a: HelpAlert) {
    if (a.status !== "ouverte" || a.candidates.length > 0) return false;
    return this.now().getTime() - Date.parse(a.openedAt) >= NO_ANSWER_MS;
  }

  movePerson(alert: HelpAlert, position: LatLng, accuracy: number | null = null) {
    if (!isActive(alert)) throw new HttpError(409, "Cette alerte est terminée");
    this.setPosition(alert, position, accuracy);
  }

  /** La zone approximative ne change que si la personne en est sortie : chaque tirage donne un indice de plus. */
  private setPosition(alert: HelpAlert, position: LatLng, accuracy: number | null) {
    Object.assign(alert, { position, accuracy, positionAt: this.now().toISOString() });
    if (!alert.fuzzy || distanceMeters(position, alert.fuzzy) > FUZZY_RADIUS_METERS) alert.fuzzy = fuzzyCenter(position);
  }

  /** La personne arrête l'alerte. Si le Gardien est déjà venu, son aide reste enregistrée. */
  cancel(alert: HelpAlert) {
    if (!isActive(alert)) return;
    if (alert.arrivedAt) this.finish(alert);
    else {
      if (alert.guardianId) this.notify(alert.guardianId, alert, "L'alerte est terminée", "La personne a arrêté l'alerte. Tu n'as plus besoin d'y aller.");
      this.close(alert, "annulee");
    }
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

  /** Vérifie l'âge sans garder la date. Le refus ne laisse aucune trace. */
  private checkAge(birthDate: string) {
    const age = ageOn(birthDate, this.now());
    if (age === null) throw new HttpError(400, "Cette date de naissance n'est pas valide");
    if (age < GUARDIAN_MIN_AGE) {
      throw new HttpError(403, `Merci de vouloir aider. Il faut avoir au moins ${GUARDIAN_MIN_AGE} ans pour devenir Gardien : tu pourras t'inscrire à ce moment-là.`, { reason: "trop_jeune" });
    }
  }

  /** Pour un Gardien inscrit avant la limite d'âge. Trop jeune : son compte est effacé. */
  declareAge(g: Guardian, birthDate: string) {
    if (g.age !== "a_declarer") return;
    try {
      this.checkAge(birthDate);
    } catch (e) {
      if (e instanceof HttpError && e.details.reason === "trop_jeune") this.removeGuardian(g);
      throw e;
    }
    g.age = "declare";
  }

  registerGuardian(firstName: string, birthDate: string) {
    this.checkAge(birthDate);
    const guardian: Guardian = {
      id: randomUUID(),
      firstName,
      identity: "a_faire",
      age: "declare",
      trained: false,
      charterVersion: null,
      available: false,
      radiusMeters: RADIUS_CHOICES.at(-1)!,
      hours: { start: 0, end: 0 },
      position: null,
      positionAt: null,
      accuracy: null,
      pushToken: null,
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
    return g.age !== "a_declarer" && g.identity === "verifiee" && g.trained && g.charterVersion !== null;
  }

  guardianView(g: Guardian) {
    const { position: _position, positionAt: _positionAt, accuracy: _accuracy, pushToken, ...profile } = g;
    return { ...profile, notifications: pushToken !== null && this.options.push !== undefined, radiusChoices: RADIUS_CHOICES, minAge: GUARDIAN_MIN_AGE, ready: this.isReady(g), demo: this.options.demo };
  }

  /** Un téléphone ne reçoit que les alertes du dernier compte qui s'y est connecté. */
  setPushToken(g: Guardian, token: string | null) {
    if (token) for (const other of this.guardians.values()) if (other.pushToken === token) other.pushToken = null;
    g.pushToken = token;
  }

  requestIdentity(g: Guardian) {
    if (g.identity === "verifiee") return;
    g.identity = this.options.demo ? "verifiee" : "en_attente";
  }

  setAvailability(g: Guardian, change: Partial<Pick<Guardian, "available" | "radiusMeters" | "hours">>) {
    if (change.available && !this.isReady(g)) throw new HttpError(403, "Termine d'abord les étapes d'inscription");
    Object.assign(g, change);
    // Hors disponibilité, le serveur ne garde pas la position, sauf pendant une aide en cours.
    if (!g.available && !this.activeFor(g.id)) forget(g);
  }

  private activeFor(guardianId: string) {
    return this.alerts.find((a) => a.guardianId === guardianId && a.status === "prise_en_charge");
  }

  /** Signal régulier de l'app : enregistre la position et renvoie ce que le Gardien doit voir. */
  heartbeat(g: Guardian, position: LatLng, accuracy: number | null = null) {
    const current = this.activeFor(g.id);
    const now = this.now().toISOString();
    if (g.available || current) Object.assign(g, { position, positionAt: now, accuracy });
    if (current) {
      current.guardianSeenAt = now;
      if (current.position && distanceMeters(position, current.position) <= ON_SITE_METERS) {
        current.arrivedAt ??= now;
        current.leftAt = now;
      }
    }
    this.tick();
    return this.guardianState(g);
  }

  /** L'alerte peut lui parvenir maintenant : par notification, ou dans l'app ouverte. */
  private isReachable(g: Guardian) {
    if (this.options.push && g.pushToken) return true;
    return g.positionAt !== null && this.now().getTime() - Date.parse(g.positionAt) <= APP_OPEN_MS;
  }

  /** Peut répondre à cette alerte, sans parler de distance. */
  private canAnswer(g: Guardian, a: HelpAlert): boolean {
    return (
      a.status === "ouverte" &&
      g.available &&
      this.isReady(g) &&
      g.position !== null &&
      !a.refusedBy.includes(g.id) &&
      !this.activeFor(g.id) &&
      isWithinHours(parisHour(this.now()), g.hours) &&
      distanceMeters(g.position, a.fuzzy!) <= LEFT_METERS
    );
  }

  /** L'alerte lui a été proposée. Elle le reste après l'appel aux suivants : il peut encore accepter. */
  private canSee(g: Guardian, a: HelpAlert) {
    return a.offers.some((o) => o.guardianId === g.id) && this.canAnswer(g, a);
  }

  private isInReach(g: Guardian, a: HelpAlert): boolean {
    const [from, to] = [g.position!, a.position!];
    const reach = Math.min(g.radiusMeters, ALERT_RADIUS_METERS);
    const last = a.checks[g.id];
    if (last?.reach === reach && distanceMeters(last.from, from) < RECHECK_METERS && distanceMeters(last.to, to) < RECHECK_METERS) return last.inReach;
    const count = (last?.count ?? 0) + 1;
    if (count > MAX_CHECKS) return false;
    const inReach = isWithinReach(distanceMeters(from, to), reach, g.accuracy, a.accuracy);
    a.checks[g.id] = { from, to, reach, count, inReach };
    return inReach;
  }

  /**
   * Contacte les Gardiens les plus proches, CONTACT_COUNT à la fois. Une place se libère quand un Gardien
   * refuse, n'est plus disponible, ou n'a pas répondu à temps. Un Gardien injoignable n'occupe pas de place,
   * mais il verra l'alerte s'il rouvre son app.
   */
  private contactNearest(a: HelpAlert) {
    const now = this.now();
    const waiting = a.offers.filter((o) => {
      const g = this.guardians.get(o.guardianId);
      return g && this.isReachable(g) && this.canAnswer(g, a) && now.getTime() - Date.parse(o.at) < CONTACT_WAIT_MS;
    });
    let places = CONTACT_COUNT - waiting.length;
    if (places <= 0) return;
    const next = [...this.guardians.values()]
      .filter((g) => !a.offers.some((o) => o.guardianId === g.id) && this.canAnswer(g, a) && this.isInReach(g, a))
      .sort((x, y) => distanceMeters(x.position!, a.position!) - distanceMeters(y.position!, a.position!));
    for (const g of next) {
      if (places <= 0) break;
      if (this.isReachable(g)) places--;
      a.offers.push({ guardianId: g.id, at: now.toISOString() });
      // Le texte s'affiche sur un écran verrouillé : il ne contient ni prénom, ni lieu.
      this.notify(g.id, a, "Quelqu'un a besoin d'aide", `À moins de ${ALERT_RADIUS_METERS} m de toi. Ouvre l'app pour répondre.`, true, () => this.canSee(g, a));
    }
  }

  guardianState(g: Guardian) {
    const mine = this.activeFor(g.id);
    if (mine) return { alert: this.selectedView(mine), testimonyDue: null };
    const open = this.alerts
      .filter((a) => this.canSee(g, a))
      .sort((a, b) => distanceMeters(g.position!, a.fuzzy!) - distanceMeters(g.position!, b.fuzzy!));
    const seen = open.find((a) => a.candidates.some((c) => c.guardianId === g.id)) ?? open[0];
    const due = this.alerts.find((a) => a.guardianId === g.id && a.status === "resolue" && !a.testimony);
    return {
      alert: seen
        ? {
            id: seen.id,
            phase: seen.candidates.some((c) => c.guardianId === g.id) ? ("attente" as const) : ("proposee" as const),
            createdAt: seen.createdAt,
            zone: { center: seen.fuzzy!, radiusMeters: FUZZY_RADIUS_METERS },
            withinMeters: ALERT_RADIUS_METERS,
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
      /** Âge de cette position : le téléphone de la personne peut ne plus rien envoyer. */
      positionAgeMs: a.positionAt ? this.now().getTime() - Date.parse(a.positionAt) : null,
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
      this.tick(); // contacte le suivant sans attendre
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
    if (!g.available) forget(g);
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
    if (from === "personne") this.notify(alert.guardianId!, alert, "Nouveau message", "La personne que tu aides t'a écrit.");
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
    this.revokeTokens(g.id);
    for (const a of this.alerts) {
      a.candidates = a.candidates.filter((c) => c.guardianId !== g.id);
      delete a.checks[g.id];
    }
  }

  // ---- Modération ----

  /** `adult` : la pièce d'identité confirme l'âge minimum. On n'enregistre que ce résultat, pas la date. */
  setIdentity(guardianId: string, approved: boolean, adult: boolean) {
    const g = this.guardians.get(guardianId);
    if (!g) throw new HttpError(404, "Gardien introuvable");
    const accepted = approved && adult;
    g.identity = accepted ? "verifiee" : "refusee";
    if (accepted) g.age = "verifie";
    else this.setAvailability(g, { available: false });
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

  /** Alerte fictive près du Gardien, pour essayer l'app sans personne en danger. Avec un délai : app fermée. */
  simulateAlert(g: Guardian, delaySeconds = 0) {
    if (!g.position || !g.available) throw new HttpError(409, "Mets-toi d'abord disponible");
    if (delaySeconds > 0) {
      this.planned.set(g.id, this.now().getTime() + delaySeconds * 1000);
      return;
    }
    const { id } = this.registerPerson("Inès");
    Object.assign(this.person(id), { simulated: true });
    this.subscribe(id, "test");
    this.createAlert(id, { lat: g.position.lat + 0.0011, lng: g.position.lng + 0.0009 });
  }

  /** Place le Gardien sur le lieu de l'alerte fictive. */
  simulateArrival(g: Guardian) {
    const alert = this.activeFor(g.id);
    if (!alert) throw new HttpError(409, "Aucune alerte en cours");
    return this.heartbeat(g, alert.position!);
  }

  // ---- Notifications ----

  private notify(guardianId: string, alert: { id: string }, title: string, body: string, urgent = true, stillTrue = () => true) {
    if (!this.options.push || !this.guardians.get(guardianId)?.pushToken) return;
    this.outbox.push({ guardianId, message: { title: TEST_PREFIX + title, body, urgent, alertId: alert.id }, attempts: 0, notBefore: 0, stillTrue });
  }

  private notifyRetained(a: HelpAlert) {
    const chosen = a.guardianId!;
    this.notify(chosen, a, "Tu es retenu", "Ouvre l'app pour voir où aller.", true, () => a.guardianId === chosen && isActive(a));
  }

  /** Envoie les notifications en attente. Appelé en boucle par le serveur ; un seul envoi à la fois. */
  async sendPushes() {
    const { push } = this.options;
    if (!push || this.sending) return;
    this.sending = true;
    try {
      const now = this.now().getTime();
      const due = this.outbox.filter((p) => p.notBefore <= now);
      this.outbox = this.outbox.filter((p) => p.notBefore > now);
      const ready = due.flatMap((p) => {
        const token = this.guardians.get(p.guardianId)?.pushToken;
        return token && p.stillTrue() ? [{ ...p, token }] : [];
      });
      const results = ready.length ? await push.send(ready.map((p) => ({ ...p.message, token: p.token }))).catch((error) => {
        // Une panne imprévue ne doit pas faire disparaître une alerte.
        console.error("Notifications :", error);
        return ready.map(() => "a_reessayer" as const);
      }) : [];
      results.forEach((result, i) => {
        const { token, ...pending } = ready[i];
        if (result === "jeton_invalide") this.dropPushToken(token);
        if (result === "a_reessayer" && pending.attempts + 1 < MAX_PUSH_ATTEMPTS) {
          this.outbox.push({ ...pending, attempts: pending.attempts + 1, notBefore: now + 2_000 * 2 ** pending.attempts });
        }
      });
      for (const token of (await push.deadTokens?.()) ?? []) this.dropPushToken(token);
    } finally {
      this.sending = false;
    }
  }

  private dropPushToken(token: string) {
    for (const g of this.guardians.values()) if (g.pushToken === token) g.pushToken = null;
  }

  // ---- Avancement dans le temps ----

  /** Appelé à chaque lecture et en boucle par le serveur : prévient les Gardiens, retient un Gardien, remplace un Gardien muet, ferme les alertes oubliées. */
  tick() {
    const now = this.now().getTime();
    this.alerts = this.alerts.filter((a) => isActive(a) || a.guardianId || now - Date.parse(a.createdAt) < UNANSWERED_RETENTION_MS);
    for (const g of this.guardians.values()) {
      if (!g.positionAt || now - Date.parse(g.positionAt) <= POSITION_MAX_AGE_MS || this.activeFor(g.id)) continue;
      // Il se croit disponible alors que son téléphone n'envoie plus rien, par exemple si l'app a été fermée de force.
      this.notify(g.id, { id: "disponibilite" }, "Tu ne reçois plus les alertes", "On n'a plus ta position. Ouvre l'app pour redevenir disponible.", false, () => g.available && !g.position);
      forget(g);
    }
    for (const [id, at] of this.planned) {
      if (at > now) continue;
      this.planned.delete(id);
      const g = this.guardians.get(id);
      if (g?.available && g.position && !this.activeFor(id)) this.simulateAlert(g);
    }
    for (const a of this.alerts) {
      if (a.status === "prise_en_charge" && !a.arrivedAt && now - Math.max(Date.parse(a.guardianSeenAt!), this.startedAt) > GUARDIAN_SILENCE_MS) {
        const silent = a.guardianId!;
        a.refusedBy.push(silent);
        this.reopen(a);
        this.notify(silent, a, "Tu n'es plus attendu", "Sans nouvelles de toi, l'alerte est repartie vers d'autres Gardiens.");
      }
      if (a.status !== "ouverte") continue;
      if (now - Date.parse(a.openedAt) > ALERT_EXPIRY_MS && a.candidates.length === 0) {
        this.close(a, "expiree");
        continue;
      }
      if (a.candidates.length === 0) {
        this.contactNearest(a);
        continue;
      }
      if (now - Date.parse(a.candidates[0].at) < SELECTION_WINDOW_MS) continue;
      const free = a.candidates.flatMap((c) => {
        const g = this.guardians.get(c.guardianId);
        return g?.available && g.position && this.isReady(g) && !this.activeFor(g.id) ? [{ guardianId: g.id, position: g.position }] : [];
      });
      const chosen = nearestCandidate(free, a.position!);
      const others = a.candidates.filter((c) => c.guardianId !== chosen?.guardianId);
      a.candidates = [];
      if (!chosen) continue;
      a.guardianId = chosen.guardianId;
      a.status = "prise_en_charge";
      a.codeWord = CODE_WORDS[randomInt(CODE_WORDS.length)];
      a.guardianSeenAt = this.now().toISOString();
      a.guardianLeft = false;
      this.notifyRetained(a);
      for (const c of others) this.notify(c.guardianId, a, "Un autre Gardien y va", "Merci d'avoir répondu.", false);
    }
  }

  private reopen(a: HelpAlert) {
    Object.assign(a, { status: "ouverte", guardianLeft: true, guardianId: null, codeWord: null, guardianSeenAt: null, arrivedAt: null, eta: null, leftAt: null, candidates: [], offers: [], checks: {}, messages: [], deposits: [] });
    a.openedAt = this.now().toISOString();
  }

  private close(a: HelpAlert, status: HelpStatus) {
    const g = a.guardianId ? this.guardians.get(a.guardianId) : undefined;
    a.status = status;
    a.position = null;
    a.accuracy = null;
    a.positionAt = undefined;
    a.eta = null;
    a.fuzzy = null;
    a.messages = [];
    a.candidates = [];
    a.offers = [];
    a.checks = {};
    if (g && !g.available) forget(g);
  }
}

const REFUSALS = {
  abonnement_requis: "L'alerte aux Gardiens fait partie de l'abonnement.",
  plainte_requise: "Porte plainte pour ta dernière alerte avant d'en lancer une autre.",
  limite_mensuelle: "Tu as déjà utilisé ton alerte de ce mois.",
};

const forget = (g: Guardian) => Object.assign(g, { position: null, positionAt: null, accuracy: null });

const isActive = (a: HelpAlert) => a.status === "ouverte" || a.status === "prise_en_charge";

/** Sans les coordonnées du témoin, réservées à la modération. */
const publicDeposits = (a: HelpAlert) => a.deposits.map((d) => ({ type: d.type, receivedAt: d.receivedAt }));
