import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useRef, useState } from "react";
import { Vibration } from "react-native";
import { HelpError, helpApi, isActive, type Fix, type HelpAlert, type SubscriptionState } from "./api";
import { situationOf } from "./situation";

const TOKEN_KEY = "sheapherd.entraide.jeton";
const POLL_MS = 3_000;

const toFix = (l: Location.LocationObject): Fix => ({
  position: { lat: l.coords.latitude, lng: l.coords.longitude },
  accuracy: l.coords.accuracy,
});

/** Position récente et précise ; le GPS a 8 s pour répondre, puis on se rabat sur la dernière position de moins d'une minute. */
async function currentPosition(): Promise<Fix> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") throw new Error("Autorise la position pour prévenir les Gardiens.");
  const precise = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 8_000)),
  ]);
  const found = precise ?? (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 }));
  if (!found) throw new Error("Ta position est introuvable.");
  return toFix(found);
}

/**
 * Alerte aux Gardiens, en test. Ne remplace jamais le 17 : l'écran affiche les appels d'urgence
 * au-dessus, quel que soit l'état renvoyé ici.
 */
export function useHelpAlert(visible: boolean) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [maxMeters, setMaxMeters] = useState(300);
  const [alert, setAlert] = useState<HelpAlert | null>(null);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<HelpError["reason"] | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionState | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastAnswerAt = useRef(0);
  const token = useRef<string | null>(null);
  const position = useRef<Fix | null>(null);
  /** Une réponse partie avant une action ne doit pas l'écraser. */
  const version = useRef(0);
  const hadGuardian = useRef(false);

  const receive = useCallback((next: HelpAlert | null) => {
    lastAnswerAt.current = Date.now();
    const guarded = next?.status === "prise_en_charge";
    if (guarded && !hadGuardian.current) Vibration.vibrate(600);
    if (!guarded && hadGuardian.current && isActive(next)) Vibration.vibrate([0, 200, 150, 200]);
    hadGuardian.current = guarded;
    setNow(Date.now());
    setAlert(next);
  }, []);

  const forget = useCallback(async () => {
    token.current = null;
    setSubscription(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }, []);

  // À l'ouverture : l'alerte est-elle proposée, et y en a-t-il une à reprendre ?
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    helpApi.status().then(
      (s) => {
        if (cancelled) return;
        setOpen(s.alerts === "test");
        setMaxMeters(s.maxMeters);
      },
      () => !cancelled && setOpen(false),
    );
    return () => {
      cancelled = true;
    };
  }, [visible]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      token.current ??= await SecureStore.getItemAsync(TOKEN_KEY);
      if (!token.current) return;
      const started = version.current;
      try {
        const latest = await helpApi.latest(token.current);
        // Une alerte finie et réglée n'a pas à réapparaître à chaque ouverture de l'app.
        const pending = latest && (isActive(latest) || latest.complaintRequired || latest.helped?.confirmed === null);
        if (!cancelled && started === version.current && pending) receive(latest);
      } catch (e) {
        if (e instanceof HelpError && e.status === 401) await forget();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [receive, forget]);

  // Abonnement : relu à l'ouverture et quand une alerte change d'état, car elle utilise le droit du mois.
  const alertStatus = alert?.status;
  const complaintRequired = alert?.complaintRequired;
  useEffect(() => {
    if (!visible || !open) return;
    let cancelled = false;
    void (async () => {
      token.current ??= await SecureStore.getItemAsync(TOKEN_KEY);
      if (!token.current) return;
      const started = version.current;
      const next = await helpApi.subscription(token.current).catch(() => null);
      if (next && !cancelled && started === version.current) setSubscription(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, open, alertStatus, complaintRequired]);

  const active = isActive(alert) && !lost;
  const alertId = alert?.id;

  // Alerte en cours : suit la position et demande des nouvelles, même si l'espace SOS est refermé.
  useEffect(() => {
    if (!active || !alertId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let watcher: Location.LocationSubscription | null = null;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5 }, (l) => {
      position.current = toFix(l);
    }).then(
      (w) => (stopped ? w.remove() : (watcher = w)),
      () => undefined,
    );
    const poll = async () => {
      const started = version.current;
      try {
        const next = position.current
          ? await helpApi.move(token.current!, alertId, position.current)
          : await helpApi.latest(token.current!);
        if (!stopped && started === version.current) receive(next);
      } catch (e) {
        if (!stopped && started === version.current && e instanceof HelpError) {
          if (e.status === 401 || e.status === 404) {
            setLost(true);
            void forget();
          } else if (e.status === 409) {
            // Terminée entre-temps, par le Gardien ou faute de réponse.
            await helpApi.latest(token.current!).then((a) => !stopped && receive(a), () => undefined);
          }
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    const clock = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(clock);
      watcher?.remove();
    };
  }, [active, alertId, receive, forget]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    version.current++;
    try {
      await action();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      version.current++;
      setBusy(false);
    }
  }, []);

  /** Inscrit ce téléphone s'il ne l'est pas, ou si le serveur ne le connaît plus. */
  const withAccount = async <T,>(firstName: string, action: (t: string) => Promise<T>): Promise<T> => {
    const attempt = async () => {
      if (!token.current) {
        token.current = (await helpApi.register(firstName || "Quelqu'un")).token;
        await SecureStore.setItemAsync(TOKEN_KEY, token.current);
      }
      return action(token.current);
    };
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof HelpError) || e.status !== 401) throw e;
      await forget();
      return attempt();
    }
  };

  const launch = (typedName: string) =>
    run(async () => {
      setBlocked(null);
      const here = await currentPosition();
      position.current = here;
      const firstName = typedName.trim();
      try {
        const created = await withAccount(firstName, (t) => helpApi.create(t, here, firstName || undefined));
        setLost(false);
        receive(created);
      } catch (e) {
        if (e instanceof HelpError && e.reason === "plainte_requise") {
          receive(await helpApi.latest(token.current!)); // affiche le formulaire de plainte
          return;
        }
        if (e instanceof HelpError && e.reason) {
          setBlocked(e.reason);
          return;
        }
        if (e instanceof HelpError && e.status === 0) {
          throw new Error("On ne sait pas si l'alerte est partie. Ne compte pas dessus : appelle le 17.");
        }
        throw e;
      }
    });

  const update = (action: (t: string, id: string) => Promise<HelpAlert>) =>
    run(async () => receive(await action(token.current!, alert!.id)));

  return {
    open,
    alert,
    situation: situationOf(alert, lastAnswerAt.current, now, lost),
    position: position.current?.position ?? null,
    maxMeters,
    busy,
    error,
    blocked,
    subscription,
    subscribeTest: () =>
      run(async () => {
        setSubscription(await withAccount("", helpApi.subscribeTest));
        setBlocked(null);
      }),
    unsubscribe: () => run(async () => setSubscription(await helpApi.unsubscribe(token.current!))),
    launch,
    stop: () => update(helpApi.stop),
    send: (text: string) => update((t, id) => helpApi.message(t, id, text)),
    confirm: (helped: boolean) => update((t, id) => helpApi.confirm(t, id, helped)),
    complaint: (reference: string) => update((t, id) => helpApi.complaint(t, id, reference)),
    /** Revient à l'écran de départ, sans rien changer à la limite. */
    dismiss: () => {
      setAlert(null);
      setLost(false);
      setError(null);
      setBlocked(null);
    },
    /** Réservé aux essais : repart avec une identité neuve, donc sans la limite d'une alerte par mois. */
    restartTest: () =>
      run(async () => {
        // Le serveur efface l'ancien compte. S'il ne répond pas, le téléphone l'oublie quand même.
        if (token.current) await helpApi.removeAccount(token.current).catch(() => undefined);
        await forget();
        setAlert(null);
        setLost(false);
        setBlocked(null);
      }),
  };
}

export type HelpAlertControl = ReturnType<typeof useHelpAlert>;
