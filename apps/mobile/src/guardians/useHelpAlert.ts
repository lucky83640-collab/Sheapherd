import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useRef, useState } from "react";
import { Vibration } from "react-native";
import { HelpError, helpApi, isActive, type Fix, type HelpAlert, type SubscriptionState } from "./api";
import { LocationError, locate } from "./locate";
import { newRequestId, sendUntilAnswered } from "./send";
import { bannerOf, situationOf, type Sending } from "./situation";
import { followPosition } from "./tracking";

const TOKEN_KEY = "sheapherd.entraide.jeton";
const CODE_KEY = "sheapherd.entraide.code";
const POLL_MS = 3_000;

const phone = {
  allowed: async () => (await Location.requestForegroundPermissionsAsync()).granted,
  current: () => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
  lastKnown: (maxAge: number, requiredAccuracy: number) => Location.getLastKnownPositionAsync({ maxAge, requiredAccuracy }),
};

/** Le coffre du téléphone peut échouer. Cela ne doit jamais empêcher une alerte de partir. */
const vault = {
  get: (key: string) => SecureStore.getItemAsync(key).catch(() => null),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value).catch((e) => console.warn("Enregistrement impossible", e)),
  remove: (key: string) => SecureStore.deleteItemAsync(key).catch((e) => console.warn("Effacement impossible", e)),
};

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** « injoignable » n'est pas « fermé » : une alerte peut encore partir si la connexion revient. */
export type Availability = "inconnu" | "ouvert" | "ferme" | "injoignable";

/**
 * Alerte aux Gardiens, en test. Ne remplace jamais le 17 : l'écran affiche les appels d'urgence
 * au-dessus, quel que soit l'état renvoyé ici.
 */
export function useHelpAlert(visible: boolean) {
  const [availability, setAvailability] = useState<Availability>("inconnu");
  const [maxMeters, setMaxMeters] = useState(500);
  const [codeRequired, setCodeRequired] = useState(false);
  const [hasAccount, setHasAccount] = useState(false);
  /** Code d'essai déjà donné sur ce téléphone. */
  const [hasCode, setHasCode] = useState(false);
  const [alert, setAlert] = useState<HelpAlert | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** L'erreur affichée se règle dans les réglages du téléphone. */
  const [fixInSettings, setFixInSettings] = useState(false);
  const [blocked, setBlocked] = useState<HelpError["reason"] | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionState | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastAnswerAt = useRef(0);
  const token = useRef<string | null>(null);
  const position = useRef<Fix | null>(null);
  /** Une réponse partie avant une action ne doit pas l'écraser. */
  const version = useRef(0);
  const hadGuardian = useRef(false);
  /** Envoi ou annulation en cours. Un nouveau remplace l'ancien. `wake` écourte l'attente entre deux essais. */
  const job = useRef<{ requestId: string; cancelled: boolean; wake?: () => void } | null>(null);
  const nudge = useRef<(() => void) | null>(null);

  const receive = useCallback((next: HelpAlert | null) => {
    lastAnswerAt.current = Date.now();
    const guarded = next?.status === "prise_en_charge";
    if (guarded && !hadGuardian.current) Vibration.vibrate(600);
    hadGuardian.current = guarded;
    setNow(Date.now());
    setAlert(next);
  }, []);

  const loadToken = useCallback(async () => {
    token.current ??= await vault.get(TOKEN_KEY);
    setHasAccount(token.current !== null);
    return token.current;
  }, []);

  const forget = useCallback(async () => {
    token.current = null;
    setHasAccount(false);
    setSubscription(null);
    await vault.remove(TOKEN_KEY);
  }, []);

  // À l'ouverture : l'alerte est-elle proposée ? Sans réponse, on redemande tant que l'écran est affiché.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = () =>
      helpApi.status().then(
        (s) => {
          if (cancelled) return;
          setAvailability(s.alerts === "test" ? "ouvert" : "ferme");
          setMaxMeters(s.maxMeters);
          setCodeRequired(s.codeRequired === true);
        },
        (e) => {
          if (cancelled) return;
          const closed = e instanceof HelpError && (e.status === 403 || e.status === 404);
          setAvailability(closed ? "ferme" : "injoignable");
          if (!closed) timer = setTimeout(ask, 5_000);
        },
      );
    void ask();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible]);

  // Au démarrage de l'app : y a-t-il une alerte à reprendre ? Sans réseau, on redemande jusqu'à le savoir.
  useEffect(() => {
    let cancelled = false;
    followPosition(null);
    void vault.get(CODE_KEY).then((code) => setHasCode(code !== null));
    void (async () => {
      if (!(await loadToken())) return;
      const started = version.current;
      const outdated = () => cancelled || started !== version.current;
      try {
        const answer = await sendUntilAnswered(() => helpApi.latest(token.current!), {
          cancelled: outdated,
          wait: (ms) => new Promise((r) => setTimeout(r, ms)),
          delays: [2_000, 5_000, 15_000],
        });
        if (!answer.done || outdated()) return;
        const latest = answer.value;
        // Une alerte finie et réglée n'a pas à réapparaître à chaque ouverture de l'app.
        if (latest && (isActive(latest) || latest.complaintRequired || latest.helped?.confirmed === null)) receive(latest);
      } catch (e) {
        if (!outdated() && e instanceof HelpError && e.status === 401) await forget();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [receive, forget, loadToken]);

  // Abonnement : relu à l'ouverture et quand une alerte change d'état, car elle utilise le droit du mois.
  const alertStatus = alert?.status;
  const complaintRequired = alert?.complaintRequired;
  useEffect(() => {
    if (!visible || availability !== "ouvert") return;
    let cancelled = false;
    void (async () => {
      if (!(await loadToken())) return;
      const started = version.current;
      const next = await helpApi.subscription(token.current!).catch(() => null);
      if (next && !cancelled && started === version.current) setSubscription(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, availability, alertStatus, complaintRequired, loadToken]);

  const active = isActive(alert) && !lost;
  const alertId = alert?.id;

  // Dès l'envoi et jusqu'à la fin de l'alerte, la position reste suivie, même écran verrouillé.
  const following = active || sending?.phase === "envoi";
  useEffect(() => {
    if (!following) return;
    followPosition((fix) => {
      position.current = fix;
      nudge.current?.();
    });
    return () => followPosition(null);
  }, [following]);

  // Alerte en cours : envoie la position et demande des nouvelles, même si l'espace SOS est refermé.
  useEffect(() => {
    if (!active || !alertId) return;
    let stopped = false;
    let running = false;
    let last = 0;
    const poll = async () => {
      if (stopped || running || Date.now() - last < POLL_MS) return;
      running = true;
      last = Date.now();
      const started = version.current;
      const current = () => !stopped && started === version.current;
      const accept = (next: HelpAlert | null) => {
        if (!current()) return;
        if (next?.id === alertId) receive(next);
        else setLost(true);
      };
      try {
        accept(position.current ? await helpApi.move(token.current!, alertId, position.current) : await helpApi.latest(token.current!));
      } catch (e) {
        if (current() && e instanceof HelpError) {
          if (e.status === 401 || e.status === 404) {
            setLost(true);
            if (e.status === 401) void forget();
          } else if (e.status === 409) {
            // Terminée entre-temps, par le Gardien ou faute de réponse.
            await helpApi.latest(token.current!).then(accept, () => undefined);
          }
        }
      } finally {
        running = false;
      }
    };
    void poll();
    // Chaque nouvelle position relance aussi : en arrière-plan, les minuteries du téléphone peuvent ralentir.
    nudge.current = () => void poll();
    const clock = setInterval(() => {
      setNow(Date.now());
      void poll();
    }, 1_000);
    return () => {
      stopped = true;
      nudge.current = null;
      clearInterval(clock);
    };
  }, [active, alertId, receive, forget]);

  const situation = situationOf(alert, lastAnswerAt.current, now, lost);

  // Une mauvaise nouvelle se sent même si on ne regarde pas l'écran.
  const failing = (sending?.failures ?? 0) > 0;
  const bad = failing || alert?.guardianLeft || ["personne", "inconnue", "perdue", "silencieux", "sans_reponse"].includes(situation);
  useEffect(() => {
    if (bad) Vibration.vibrate([0, 200, 150, 200]);
  }, [bad]);

  const fail = useCallback((message: string, inSettings = false) => {
    setError(message);
    setFixInSettings(inSettings);
  }, []);

  /** `failure` : ce qui n'a pas eu lieu, à dire avant la cause. */
  const run = useCallback(
    async (action: () => Promise<void>, failure = "") => {
      setBusy(true);
      setError(null);
      setFixInSettings(false);
      version.current++;
      try {
        await action();
        return true;
      } catch (e) {
        fail(`${failure}${textOf(e)}`);
        return false;
      } finally {
        version.current++;
        setBusy(false);
      }
    },
    [fail],
  );

  /** Inscrit ce téléphone s'il ne l'est pas, ou si le serveur ne le connaît plus. */
  const withAccount = async <T,>(firstName: string, action: (t: string) => Promise<T>): Promise<T> => {
    const attempt = async () => {
      if (!(await loadToken())) {
        const code = (await vault.get(CODE_KEY)) ?? undefined;
        token.current = (await helpApi.register(firstName || "Quelqu'un", code)).token;
        setHasAccount(true);
        await vault.set(TOKEN_KEY, token.current);
      }
      return action(token.current!);
    };
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof HelpError) || e.status !== 401) throw e;
      await forget();
      return attempt();
    }
  };

  const pause = (mine: NonNullable<typeof job.current>) => (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      mine.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  /** L'alerte est peut-être arrivée sans que la réponse revienne : on insiste jusqu'à être sûr qu'elle est annulée. */
  const undo = async (mine: NonNullable<typeof job.current>) => {
    const current = () => job.current === mine;
    if (!token.current) return;
    setSending({ phase: "annulation", failures: 0 });
    const answer = await sendUntilAnswered(() => helpApi.cancelRequest(token.current!, mine.requestId), {
      cancelled: () => !current(),
      onFailure: (failures) => current() && setSending({ phase: "annulation", failures }),
      wait: pause(mine),
    });
    if (!current()) return;
    if (!answer.done) throw new Error("On ne sait pas si l'alerte a été annulée : pas de réponse du serveur.");
    // Une autre alerte peut être en cours, lancée avant : elle continue et reste affichée.
    if (isActive(answer.value)) receive(answer.value);
  };

  const launch = async (typedName: string) => {
    if (job.current && !job.current.cancelled) return;
    job.current?.wake?.();
    const mine: NonNullable<typeof job.current> = { requestId: newRequestId(), cancelled: false };
    job.current = mine;
    const current = () => job.current === mine;
    version.current++;
    setError(null);
    setFixInSettings(false);
    setBlocked(null);
    setSending({ phase: "position", failures: 0 });
    const firstName = typedName.trim();
    try {
      position.current = await locate(phone);
      if (mine.cancelled) return;
      setSending({ phase: "envoi", failures: 0 });
      // La position est relue à chaque essai : la personne a pu bouger entre-temps.
      const answer = await sendUntilAnswered(
        () => withAccount(firstName, (t) => helpApi.create(t, position.current!, mine.requestId, firstName || undefined)),
        {
          cancelled: () => mine.cancelled,
          onFailure: (failures) => current() && !mine.cancelled && setSending({ phase: "envoi", failures }),
          wait: pause(mine),
        },
      );
      if (mine.cancelled) return await undo(mine);
      if (!answer.done) {
        mine.cancelled = true;
        await undo(mine);
        if (current()) fail("L'alerte n'a pas pu partir : pas de réponse du serveur depuis 15 minutes.");
        return;
      }
      setLost(false);
      receive(answer.value);
    } catch (e) {
      if (!current()) return;
      // Annulée : un refus du serveur veut dire qu'il n'y a pas d'alerte. Sinon, le doute est à dire.
      if (mine.cancelled) return e instanceof HelpError ? undefined : fail(textOf(e));
      if (e instanceof HelpError && e.reason === "limite_mensuelle") return setBlocked(e.reason);
      if (e instanceof HelpError && e.reason === "abonnement_requis") {
        setSubscription({ active: false, provider: null, endsAt: null, alert: { allowed: false, reason: e.reason } });
      }
      fail(`L'alerte n'est pas partie. ${textOf(e)}`, e instanceof LocationError && e.inSettings);
      // Affiche le formulaire de plainte.
      if (e instanceof HelpError && e.reason === "plainte_requise") await helpApi.latest(token.current!).then(receive, () => undefined);
    } finally {
      if (current()) {
        job.current = null;
        version.current++;
        setSending(null);
      }
    }
  };

  const cancelSending = () => {
    if (!job.current) return;
    job.current.cancelled = true;
    if (sending?.phase !== "position") setSending({ phase: "annulation", failures: 0 });
    else setSending(null);
    job.current.wake?.();
  };

  const update = (action: (t: string, id: string) => Promise<HelpAlert>, failure?: string) =>
    run(async () => receive(await action(token.current!, alert!.id)), failure);

  return {
    availability,
    /** Lancer une alerte a une chance d'aboutir : le serveur l'accepte, ou il est injoignable et ce téléphone est inscrit. */
    canLaunch: availability === "ouvert" ? hasAccount && subscription?.active !== false : availability !== "ferme" && hasAccount,
    needsCode: codeRequired && !hasAccount && !hasCode,
    alert,
    sending,
    situation,
    banner: bannerOf(situation, sending, alert?.guardian?.firstName),
    maxMeters,
    busy,
    error,
    fixInSettings,
    blocked,
    subscription,
    subscribeTest: (code?: string) =>
      run(async () => {
        if (code?.trim()) await vault.set(CODE_KEY, code.trim());
        try {
          setSubscription(await withAccount("", helpApi.subscribeTest));
          if (code?.trim()) setHasCode(true);
        } catch (e) {
          if (e instanceof HelpError && e.reason === "code_invalide") {
            await vault.remove(CODE_KEY);
            setHasCode(false);
          }
          throw e;
        }
        setBlocked(null);
      }),
    unsubscribe: () => run(async () => setSubscription(await helpApi.unsubscribe(token.current!))),
    launch,
    cancelSending,
    stop: () => update(helpApi.stop, "L'alerte n'est pas encore arrêtée. "),
    send: (text: string) => update((t, id) => helpApi.message(t, id, text), "Message pas envoyé. "),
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
