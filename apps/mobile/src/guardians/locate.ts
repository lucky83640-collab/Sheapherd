import type { Fix } from "./api";

/** Une position du téléphone, au format d'expo-location. */
export interface RawLocation {
  coords: { latitude: number; longitude: number; accuracy: number | null };
}

/** Ce que le téléphone sait faire. Séparé d'expo-location pour être testé sans téléphone. */
export interface Locator {
  allowed: () => Promise<boolean>;
  current: () => Promise<RawLocation>;
  lastKnown: (maxAgeMs: number, accuracyMeters: number) => Promise<RawLocation | null>;
}

export class LocationError extends Error {
  constructor(
    message: string,
    /** La solution est dans les réglages du téléphone. */
    readonly inSettings: boolean,
  ) {
    super(message);
  }
}

const GPS_WAIT_MS = 8_000;
/** Une position plus vague enverrait un Gardien au mauvais endroit. */
const USELESS_METERS = 500;

export const toFix = (l: RawLocation): Fix => ({
  position: { lat: l.coords.latitude, lng: l.coords.longitude },
  accuracy: l.coords.accuracy,
});

/**
 * Position à joindre à l'alerte, le plus vite possible : elle est corrigée ensuite, tant que l'alerte dure.
 * Le GPS a 8 s pour répondre ; sinon on prend la dernière position connue, même un peu ancienne.
 */
export async function locate(phone: Locator, gpsWaitMs = GPS_WAIT_MS): Promise<Fix> {
  if (!(await phone.allowed().catch(() => false))) throw new LocationError("L'app n'a pas le droit d'utiliser ta position.", true);
  const recent = await phone.lastKnown(15_000, 50).catch(() => null);
  if (recent) return toFix(recent);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const precise = await Promise.race([
    phone.current().catch(() => null),
    new Promise<null>((r) => (timer = setTimeout(() => r(null), gpsWaitMs))),
  ]);
  clearTimeout(timer);
  const usable = precise && (precise.coords.accuracy ?? 0) <= USELESS_METERS;
  const found = usable ? precise : await phone.lastKnown(5 * 60_000, 200).catch(() => null);
  if (found) return toFix(found);
  if (precise) throw new LocationError("Ta position est trop imprécise. Active « Position exacte » pour Shepherd.", true);
  throw new LocationError("Ta position est introuvable. Si tu peux, rapproche-toi d'une fenêtre ou sors.", false);
}
