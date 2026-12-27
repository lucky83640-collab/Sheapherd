/** Âge minimum pour devenir Gardien (27 déc. 2026). Se change seulement ici : le serveur et l'app s'y adaptent. */
export const GUARDIAN_MIN_AGE = 18;

/**
 * Âge en années révolues, à la date du jour à Paris. null si la date n'existe pas, est future ou invraisemblable.
 * Né un 29 février : l'anniversaire tombe le 1er mars les autres années.
 */
export function ageOn(birthDate: string, now: Date): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (birthDate > today) return null;
  const [y, m, d] = today.split("-").map(Number);
  const age = y - year - (m < month || (m === month && d < day) ? 1 : 0);
  return age <= 120 ? age : null;
}
