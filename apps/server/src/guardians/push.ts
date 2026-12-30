export interface Push {
  token: string;
  title: string;
  body: string;
  /** Alerte à traiter tout de suite : passe devant les modes de concentration de l'iPhone. */
  urgent: boolean;
  alertId: string;
}

export type PushResult = "envoye" | "jeton_invalide" | "a_reessayer" | "refuse";

export interface PushSender {
  /** Un résultat par notification, dans le même ordre. */
  send(pushes: Push[]): Promise<PushResult[]>;
  /** Jetons que les magasins déclarent morts après coup. */
  deadTokens?(): Promise<string[]>;
}

export const isExpoToken = (token: string) => /^Expo(nent)?PushToken\[[\w-]{10,100}\]$/.test(token);

const API = "https://exp.host/--/api/v2/push";
const BATCH = 100;
/** Les accusés d'Apple et de Google sont disponibles environ 15 minutes après l'envoi. */
const RECEIPT_DELAY_MS = 15 * 60_000;

interface Ticket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

/** Envoie les notifications par le service d'Expo, qui les remet à Apple et à Google. */
export class ExpoPushSender implements PushSender {
  private waiting: { id: string; token: string; at: number }[] = [];

  constructor(
    private readonly accessToken?: string,
    private readonly request: typeof fetch = fetch,
    private readonly clock: () => number = Date.now,
  ) {}

  async send(pushes: Push[]): Promise<PushResult[]> {
    const results: PushResult[] = [];
    for (let i = 0; i < pushes.length; i += BATCH) results.push(...(await this.sendBatch(pushes.slice(i, i + BATCH))));
    return results;
  }

  async deadTokens(): Promise<string[]> {
    const due = this.waiting.filter((w) => this.clock() - w.at >= RECEIPT_DELAY_MS).slice(0, 1000);
    if (due.length === 0) return [];
    const reply = await this.post<Record<string, Ticket>>("/getReceipts", { ids: due.map((w) => w.id) });
    if (typeof reply === "number") return [];
    this.waiting = this.waiting.filter((w) => !due.includes(w));
    return due.filter((w) => reply[w.id]?.status === "error" && this.explain(reply[w.id]) === "jeton_invalide").map((w) => w.token);
  }

  private async sendBatch(batch: Push[]): Promise<PushResult[]> {
    const reply = await this.post<Ticket[]>(
      "/send",
      batch.map((p) => ({
        to: p.token,
        title: p.title,
        body: p.body,
        sound: "default",
        priority: "high",
        channelId: "alertes",
        interruptionLevel: p.urgent ? "time-sensitive" : "active",
        // Une alerte vieille de 5 minutes ne doit plus sonner sur un téléphone qui se rallume.
        ttl: 300,
        // Une nouvelle notification de la même alerte remplace la précédente.
        collapseId: p.alertId,
        data: { alertId: p.alertId },
      })),
    );
    if (typeof reply === "number") {
      const retry = reply === 0 || reply === 429 || reply >= 500;
      if (!retry) console.error(`Notifications refusées par Expo (${reply})`);
      return batch.map(() => (retry ? "a_reessayer" : "refuse"));
    }
    return batch.map((p, i) => {
      const ticket = reply[i];
      if (ticket?.status !== "ok") return ticket ? this.explain(ticket) : "a_reessayer";
      if (ticket.id) this.waiting.push({ id: ticket.id, token: p.token, at: this.clock() });
      return "envoye";
    });
  }

  private explain(ticket: Ticket): PushResult {
    const error = ticket.details?.error;
    if (error === "DeviceNotRegistered") return "jeton_invalide";
    if (error === "MessageRateExceeded") return "a_reessayer";
    // Le message d'Expo peut contenir le jeton : seul le code est écrit dans le journal.
    console.error(`Notification refusée : ${error ?? "raison inconnue"}`);
    return "refuse";
  }

  /** Le contenu utile de la réponse, ou le code d'erreur (0 : serveur injoignable). */
  private async post<T>(path: string, body: unknown): Promise<T | number> {
    try {
      const res = await this.request(API + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return res.status;
      const { data } = (await res.json()) as { data?: T | null };
      return data ?? 0;
    } catch {
      return 0;
    }
  }
}
