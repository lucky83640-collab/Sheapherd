/**
 * Abonnement Protection : 2 €/mois, 1 alerte aux Gardiens par mois, non cumulable.
 * Il n'ouvre que l'alerte aux Gardiens. Le 17, le 112 et le 114 n'en dépendent jamais.
 */
export interface Subscription {
  /** « test » : abonnement d'essai gratuit. Les autres attendent la vérification des achats de chaque magasin. */
  provider: "test" | "apple" | "google";
  startedAt: string;
  /** null : se renouvelle chaque mois. Sinon, l'abonnement est arrêté et reste valable jusqu'à cette date. */
  endsAt: string | null;
}

export function isSubscribed(s: Subscription | null | undefined, now: Date): boolean {
  return !!s && (s.endsAt === null || now.getTime() < Date.parse(s.endsAt));
}

/** Fin du mois d'abonnement en cours : le même jour du mois suivant, ou le dernier jour si le mois est plus court. */
export function periodEnd(startedAt: string, now: Date): Date {
  const start = new Date(startedAt);
  for (let months = 1; ; months++) {
    const end = new Date(start);
    end.setUTCDate(1);
    end.setUTCMonth(start.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    end.setUTCDate(Math.min(start.getUTCDate(), lastDay));
    if (end > now) return end;
  }
}
