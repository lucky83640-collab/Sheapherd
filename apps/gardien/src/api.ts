import Constants from "expo-constants";

/** Adresse du serveur : celle de l'ordinateur en développement (Expo Go), sinon `extra.apiUrl` dans app.json. */
function resolveApiUrl(): string {
  const configured = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl;
  const devHost = Constants.expoConfig?.hostUri?.split(":")[0];
  const isLocal = !configured || /localhost|127\.0\.0\.1/.test(configured);
  if (__DEV__ && devHost && isLocal) return `http://${devHost}:4000`;
  return configured ?? "http://localhost:4000";
}

const API_URL = resolveApiUrl();

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Hours {
  start: number;
  end: number;
}

export interface Profile {
  id: string;
  firstName: string;
  identity: "a_faire" | "en_attente" | "verifiee" | "refusee";
  /** « a_declarer » : inscrit avant la limite d'âge. */
  age: "a_declarer" | "declare" | "verifie";
  minAge: number;
  trained: boolean;
  charterVersion: string | null;
  available: boolean;
  radiusMeters: number;
  /** Distances maximales proposées par le serveur. */
  radiusChoices: number[];
  hours: Hours;
  /** Le serveur peut envoyer des notifications à ce téléphone. */
  notifications: boolean;
  ready: boolean;
  demo: boolean;
}

export type DepositType = "video_horodatee" | "temoin_independant";
export interface Deposit {
  type: DepositType;
  receivedAt: string;
}

export interface Message {
  from: "gardien" | "personne";
  text: string;
  at: string;
}

/** Avant d'être retenu : zone approximative seulement. */
export interface OfferedAlert {
  id: string;
  phase: "proposee" | "attente";
  createdAt: string;
  zone: { center: LatLng; radiusMeters: number };
  /** Périmètre de l'alerte : la distance réelle n'est pas donnée avant d'être retenu. */
  withinMeters: number;
}

export interface AssignedAlert {
  id: string;
  phase: "retenu" | "sur_place";
  createdAt: string;
  firstName: string;
  position: LatLng;
  /** Âge de cette position. Absent si le serveur est plus ancien que l'app. */
  positionAgeMs?: number | null;
  codeWord: string;
  messages: Message[];
  deposits: Deposit[];
}

export interface Help {
  alertId: string;
  date: string;
  firstName: string | null;
  onSite: { from: string; to: string } | null;
  deposits: Deposit[];
  testimonySent: boolean;
  claim: {
    status: "en_attente_plainte" | "en_attente_enquete" | "en_attente_preuve" | "eligible" | "payee" | "refusee";
    reason: string | null;
    victimConfirmed: boolean | null;
    complaintFiled: boolean;
    offenderFound: boolean;
    proofsVerified: boolean;
    amountCents: number | null;
  };
}

export interface GuardianState {
  alert: OfferedAlert | AssignedAlert | null;
  testimonyDue: Help | null;
}

export interface Training {
  lessons: { title: string; text: string }[];
  questions: { id: string; question: string; choices: string[] }[];
  charter: string[];
  charterVersion: string;
}

export type Action = "appel_17" | "reste_avec" | "raccompagne" | "filme";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 10_000;

async function call<T>(path: string, token?: string, method = "GET", body?: object): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal: abort.signal,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Pas de connexion au serveur");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: unknown; reason?: string } | null;
    throw new ApiError(res.status, typeof data?.error === "string" ? data.error : `Erreur ${res.status}`, data?.reason);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const publicApi = {
  register: (firstName: string, birthDate: string, code?: string) =>
    call<{ id: string; token: string }>("/entraide/gardiens", undefined, "POST", { firstName, birthDate, code }),
  status: () => call<{ guardianMinAge: number; codeRequired?: boolean }>("/entraide/statut"),
  training: () => call<Training>("/entraide/formation"),
  /** Trajet à pied le plus sûr sur le vrai réseau de rues, quand la ville est couverte. */
  route: async (from: LatLng, to: LatLng): Promise<LatLng[]> => {
    const hour = new Date().getHours();
    const night = hour >= 20 || hour < 7;
    const { routes } = await call<{ routes: { profiles: string[]; positions: LatLng[] }[] }>(
      `/itineraires?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}&night=${night}`,
    );
    return (routes.find((r) => r.profiles.includes("equilibre")) ?? routes[0]).positions;
  },
};

/** Appels faits au nom du Gardien connecté. */
export function guardianApi(token: string) {
  const get = <T,>(p: string) => call<T>(`/entraide/moi${p}`, token);
  const post = <T,>(p: string, body?: object) => call<T>(`/entraide/moi${p}`, token, "POST", body ?? {});
  const alert = <T = GuardianState,>(id: string, verb: string, body?: object) => post<T>(`/alertes/${id}/${verb}`, body);
  return {
    profile: () => get<Profile>(""),
    remove: () => call<void>("/entraide/moi", token, "DELETE"),
    declareAge: (birthDate: string) => post<Profile>("/age", { birthDate }),
    requestIdentity: () => post<Profile>("/identite"),
    train: (answers: Record<string, number>) => post<Profile>("/formation", { answers }),
    signCharter: (version: string) => post<Profile>("/charte", { version }),
    availability: (change: Partial<Pick<Profile, "available" | "radiusMeters" | "hours">>) =>
      call<Profile>("/entraide/moi/disponibilite", token, "PUT", change),
    pushToken: (pushToken: string | null) => call<Profile>("/entraide/moi/notifications", token, "PUT", { token: pushToken }),
    signal: (position: LatLng, accuracy: number | null) => post<GuardianState>("/signal", { position, accuracy }),
    state: () => get<GuardianState>("/etat"),
    helps: () => get<Help[]>("/aides"),
    accept: (id: string) => alert(id, "accepter"),
    refuse: (id: string) => alert(id, "refuser"),
    abandon: (id: string) => alert(id, "abandonner"),
    finish: (id: string) => alert(id, "terminer"),
    message: (id: string, text: string) => alert(id, "messages", { text }),
    testify: (id: string, actions: Action[], text: string) => alert(id, "temoignage", { actions, text }),
    depositVideo: (id: string, sha256: string) => alert<Deposit[]>(id, "preuves", { type: "video_horodatee", sha256 }),
    depositWitness: (id: string, witness: { firstName: string; phone: string }) =>
      alert<Deposit[]>(id, "preuves", { type: "temoin_independant", witness, consent: true }),
    /** Avec un délai, laisse le temps de verrouiller le téléphone pour essayer la notification. */
    demoAlert: (delaySeconds = 0) => call<GuardianState>("/entraide/demo/alerte", token, "POST", { delaySeconds }),
    demoArrival: () => call<GuardianState>("/entraide/demo/arrivee", token, "POST", {}),
  };
}

export type GuardianApi = ReturnType<typeof guardianApi>;
export const isAssigned = (a: GuardianState["alert"]): a is AssignedAlert => a?.phase === "retenu" || a?.phase === "sur_place";
