import { Ionicons } from "@expo/vector-icons";
import { useKeepAwake } from "expo-keep-awake";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import MapView, { Circle, Marker, Polyline } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isAssigned, publicApi, type AssignedAlert, type GuardianApi, type Hours, type LatLng, type OfferedAlert, type Profile } from "../api";
import { Glass } from "../components/Glass";
import { MapControl } from "../components/MapControl";
import { UserLocationMarker } from "../components/UserLocationMarker";
import { Button, openEmergency, text } from "../components/ui";
import { formatDistance, formatRadius, nearestOnPath, remainingDistance } from "../geo";
import { WALK_M_PER_MIN, colors, radius } from "../theme";
import { useClosedAppAlerts, type ClosedAppAlerts } from "../notifications";
import { useGuardian } from "../useGuardian";
import { ChatSheet } from "./ChatSheet";
import { OnSiteScreen } from "./OnSiteScreen";
import { RewardsSheet } from "./RewardsSheet";
import { SettingsSheet } from "./SettingsSheet";
import { TestimonyScreen } from "./TestimonyScreen";

const toCoord = (p: LatLng) => ({ latitude: p.lat, longitude: p.lng });
const DEFAULT_REGION = { latitude: 43.2965, longitude: 5.377, latitudeDelta: 0.02, longitudeDelta: 0.02 };
/** Au-delà de cet écart au trajet, on en calcule un nouveau. */
const OFF_ROUTE_METERS = 60;

export function HomeScreen({
  api,
  profile,
  onChange,
  onSignedOut,
}: {
  api: GuardianApi;
  profile: Profile;
  onChange: (p: Profile) => void;
  onSignedOut: () => void;
}) {
  const { state, location, error, notice, dismissNotice, act, fail } = useGuardian(api, profile, onSignedOut);
  const [sheet, setSheet] = useState<"recompenses" | "reglages" | "messages" | null>(null);
  const alert = state.alert;
  const assigned = isAssigned(alert) ? alert : null;
  const closedApp = useClosedAppAlerts(api, profile, assigned !== null);

  // Une alerte passe devant tout le reste.
  const phase = alert?.phase;
  useEffect(() => {
    if (phase) setSheet((s) => (s === "messages" ? s : null));
  }, [phase]);

  const abandon = (a: AssignedAlert) =>
    Alert.alert("Arrêter d'aider ?", `L'alerte de ${a.firstName} repart vers les autres Gardiens. Si le danger est réel, appelle le 17.`, [
      { text: "Continuer d'aider", style: "cancel" },
      { text: "Arrêter", style: "destructive", onPress: () => void act(() => api.abandon(a.id), true) },
    ]);

  const chat = assigned && (
    <Modal visible={sheet === "messages"} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(null)}>
      <ChatSheet alert={assigned} onSend={(t) => act(() => api.message(assigned.id, t))} error={error} onClose={() => setSheet(null)} />
    </Modal>
  );

  if (state.testimonyDue) {
    const help = state.testimonyDue;
    return <TestimonyScreen help={help} error={error} onSend={(actions, t) => act(() => api.testify(help.alertId, actions, t), true)} />;
  }
  if (assigned?.phase === "sur_place") {
    return (
      <>
        <OnSiteScreen
          api={api}
          alert={assigned}
          error={error}
          onFinish={() => act(() => api.finish(assigned.id), true)}
          onLeave={() => abandon(assigned)}
          onMessages={() => setSheet("messages")}
        />
        {chat}
      </>
    );
  }
  return (
    <>
      <GuardianMap
        profile={profile}
        location={location}
        alert={alert}
        error={error}
        notice={notice}
        onDismissNotice={dismissNotice}
        closedApp={closedApp.status}
        onToggle={(available) =>
          api.availability({ available }).then((p) => {
            onChange(p);
            if (available) closedApp.propose();
          }, fail)
        }
        onAccept={(id) => act(() => api.accept(id))}
        onRefuse={(id) => act(() => api.refuse(id), true)}
        onAbandon={abandon}
        onOpen={setSheet}
        onDemoAlert={(delay) => act(() => api.demoAlert(delay))}
        onDemoArrival={() => act(() => api.demoArrival())}
      />
      {chat}
      <Modal
        visible={sheet === "recompenses" || sheet === "reglages"}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSheet(null)}
      >
        {sheet === "recompenses" && <RewardsSheet api={api} onClose={() => setSheet(null)} />}
        {sheet === "reglages" && (
          <SettingsSheet
            api={api}
            profile={profile}
            closedApp={closedApp}
            onChange={onChange}
            onRewards={() => setSheet("recompenses")}
            onSignedOut={onSignedOut}
            onClose={() => setSheet(null)}
          />
        )}
      </Modal>
    </>
  );
}

function KeepAwake() {
  useKeepAwake();
  return null;
}

function GuardianMap({
  profile,
  location,
  alert,
  error,
  notice,
  onDismissNotice,
  closedApp,
  onToggle,
  onAccept,
  onRefuse,
  onAbandon,
  onOpen,
  onDemoAlert,
  onDemoArrival,
}: {
  profile: Profile;
  location: ReturnType<typeof useGuardian>["location"];
  alert: OfferedAlert | AssignedAlert | null;
  error: string | null;
  notice: string | null;
  onDismissNotice: () => void;
  closedApp: ClosedAppAlerts;
  onToggle: (available: boolean) => Promise<void>;
  onAccept: (id: string) => Promise<boolean>;
  onRefuse: (id: string) => Promise<boolean>;
  onAbandon: (a: AssignedAlert) => void;
  onOpen: (s: "recompenses" | "reglages" | "messages") => void;
  onDemoAlert: (delaySeconds?: number) => Promise<boolean>;
  onDemoArrival: () => Promise<boolean>;
}) {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView>(null);
  const [busy, setBusy] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(0);
  const { position } = location;
  const assigned = isAssigned(alert) ? alert : null;
  const offered = alert && !isAssigned(alert) ? alert : null;
  const { path, onStreets } = useWalkingRoute(position, assigned?.position ?? null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  // Cadre la carte sur ce qui compte : la zone, le trajet, ou le rayon d'alerte autour de moi.
  const hasPosition = position !== null;
  const frame = () => {
    if (!position) return;
    const points = assigned
      ? [position, assigned.position, ...path]
      : offered
        ? [position, ...around(offered.zone.center, offered.zone.radiusMeters)]
        : around(position, profile.radiusMeters);
    mapRef.current?.fitToCoordinates(points.map(toCoord), {
      edgePadding: { top: insets.top + 110, bottom: (alert ? sheetHeight : 90) + 40, left: 40, right: alert ? 40 : 70 },
      animated: true,
    });
  };
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const pathKey = path.length;
  useEffect(() => {
    frameRef.current();
  }, [hasPosition, alert?.id, alert?.phase, profile.radiusMeters, pathKey, sheetHeight]);

  const left = assigned && position ? remainingDistance(path, position) : 0;
  const problem =
    error ??
    (location.status === "denied" || location.status === "blocked"
      ? "Autorise la position pour recevoir les alertes"
      : location.status === "unavailable"
        ? "Active la localisation du téléphone"
        : null);

  return (
    <View style={styles.root}>
      {(profile.available || assigned) && <KeepAwake />}
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_REGION}
        showsPointsOfInterests={false}
        toolbarEnabled={false}
        onMapReady={() => frameRef.current()}
      >
        {position && <UserLocationMarker position={position} />}
        {position && !alert && profile.available && (
          <Circle center={toCoord(position)} radius={profile.radiusMeters} fillColor="rgba(0,122,255,0.09)" strokeColor="rgba(0,122,255,0.5)" strokeWidth={1.5} />
        )}
        {offered && (
          <Circle
            center={toCoord(offered.zone.center)}
            radius={offered.zone.radiusMeters}
            fillColor="rgba(255,59,48,0.17)"
            strokeColor={colors.danger}
            strokeWidth={2}
          />
        )}
        {assigned && path.length > 1 && (
          <>
            <Polyline coordinates={path.map(toCoord)} strokeColor="#FFFFFF" strokeWidth={10} />
            <Polyline coordinates={path.map(toCoord)} strokeColor={colors.primary} strokeWidth={6} lineDashPattern={onStreets ? undefined : [8, 8]} />
          </>
        )}
        {assigned && (
          <Marker coordinate={toCoord(assigned.position)} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel={`Position de ${assigned.firstName}`}>
            <View style={styles.halo}>
              <View style={styles.ring}>
                <View style={styles.dot} />
              </View>
            </View>
          </Marker>
        )}
      </MapView>

      <View style={[styles.top, { top: insets.top + 8 }]}>
        <Glass rounded={radius.sheet}>
          <View style={styles.bar}>
            {assigned ? (
              <>
                <View style={styles.flex}>
                  <Text style={styles.big}>{formatDistance(left)}</Text>
                  <Text style={text.small}>{Math.max(1, Math.round(left / WALK_M_PER_MIN))} min restantes</Text>
                </View>
                <Pressable style={styles.stop} onPress={() => onAbandon(assigned)} accessibilityRole="button">
                  <Text style={styles.stopText}>Arrêter</Text>
                </Pressable>
              </>
            ) : offered ? (
              <>
                <Ionicons name="alert-circle" size={36} color={colors.danger} />
                <View style={styles.flex}>
                  <Text style={styles.barTitle}>Quelqu'un a besoin d'aide</Text>
                  <Text style={text.small}>{ago(offered.createdAt)}</Text>
                </View>
              </>
            ) : (
              <>
                <View style={[styles.status, { backgroundColor: profile.available ? colors.success : colors.gray }]} />
                <View style={styles.flex}>
                  <Text style={styles.barTitle}>{profile.available ? "Disponible" : "En pause"}</Text>
                  <Text style={text.small}>
                    {profile.available && !withinHours(profile.hours) ? "Hors de tes horaires" : profile.available ? `Alertes à moins de ${formatRadius(profile.radiusMeters)}` : "Tu ne reçois aucune alerte"}
                  </Text>
                </View>
                <Switch
                  value={profile.available}
                  onValueChange={(v) => void run(() => onToggle(v))}
                  disabled={busy}
                  trackColor={{ true: colors.success }}
                  accessibilityLabel="Disponible pour aider"
                />
              </>
            )}
          </View>
        </Glass>
        {problem && (
          <Pressable
            style={styles.problem}
            disabled={location.status !== "denied" && location.status !== "blocked"}
            onPress={() => (location.status === "blocked" ? void location.openSettings() : void location.start())}
          >
            <Text style={styles.problemText}>{problem}</Text>
          </Pressable>
        )}
      </View>

      {!alert && (
        <>
          <View style={[styles.controls, { bottom: insets.bottom + 18 }]}>
            <MapControl icon="navigate" label="Me centrer sur la carte" primary onPress={frame} />
            <MapControl icon="gift" label="Mes récompenses" onPress={() => onOpen("recompenses")} />
            <MapControl icon="settings-sharp" label="Réglages" onPress={() => onOpen("reglages")} />
          </View>
          <View style={[styles.bottomLeft, { bottom: insets.bottom + 18 }]}>
            {profile.demo && profile.available && position && (
              <Button title="Simuler une alerte" icon="flask" kind="plain" onPress={() => void run(() => onDemoAlert())} busy={busy} />
            )}
            {profile.demo && profile.available && position && closedApp === "actif" && (
              <Button title="Dans 15 s, app fermée" icon="lock-closed" kind="plain" onPress={() => void run(() => onDemoAlert(15))} busy={busy} />
            )}
            <Glass>
              <Pressable style={styles.legend} onPress={onDismissNotice} disabled={!notice}>
                <Ionicons name="shield-checkmark" size={20} color={colors.primary} />
                <Text style={styles.legendText}>
                  {notice ?? (!profile.available
                      ? "Mets-toi disponible pour aider."
                      : closedApp === "actif"
                        ? "Aucune alerte près de toi. Tu seras prévenu même app fermée."
                        : "Aucune alerte près de toi. Garde l'app ouverte.")}
                </Text>
              </Pressable>
            </Glass>
          </View>
        </>
      )}

      {alert && (
        <View style={[styles.sheet, { bottom: insets.bottom + 12 }]} onLayout={(e) => setSheetHeight(e.nativeEvent.layout.height)}>
          <Glass rounded={radius.sheet}>
            <View style={styles.sheetBody}>
              {offered && (
                <Offer
                  alert={offered}
                  busy={busy}
                  onAccept={() => void run(() => onAccept(offered.id))}
                  onRefuse={() => void run(() => onRefuse(offered.id))}
                />
              )}
              {assigned && (
                <Going alert={assigned} onMessages={() => onOpen("messages")} />
              )}
              {assigned && profile.demo && (
                <Button title="Simuler mon arrivée" icon="flask" kind="plain" onPress={() => void run(onDemoArrival)} busy={busy} />
              )}
            </View>
          </Glass>
        </View>
      )}
    </View>
  );
}

function Offer({ alert, busy, onAccept, onRefuse }: { alert: OfferedAlert; busy: boolean; onAccept: () => void; onRefuse: () => void }) {
  if (alert.phase === "attente") {
    return (
      <>
        <Text style={styles.sheetTitle}>Merci, on choisit le plus proche</Text>
        <Text style={text.sub}>Encore quelques secondes. Reste sur cet écran.</Text>
        <Button title="Finalement, je ne peux pas" kind="soft" onPress={onRefuse} busy={busy} />
      </>
    );
  }
  return (
    <>
      <Text style={styles.sheetTitle}>À moins de {formatRadius(alert.withinMeters)} de toi</Text>
      <Text style={text.sub}>La position exacte n'est montrée qu'au Gardien retenu.</Text>
      <View style={styles.warning}>
        <Ionicons name="warning" size={20} color={colors.warning} />
        <Text style={[text.small, styles.flex, styles.dark]}>N'y va que si tu te sens en sécurité. Tu peux refuser sans conséquence.</Text>
      </View>
      <Button title="Je peux y aller" onPress={onAccept} busy={busy} />
      <Button title="Pas cette fois" kind="soft" onPress={onRefuse} disabled={busy} />
    </>
  );
}

/** Au-delà, le téléphone de la personne n'envoie plus sa position : elle a pu bouger. */
const STALE_POSITION_MS = 60_000;

function Going({ alert, onMessages }: { alert: AssignedAlert; onMessages: () => void }) {
  const [callError, setCallError] = useState<string | null>(null);
  const received = alert.messages.filter((m) => m.from === "personne").length;
  return (
    <>
      <View style={styles.person}>
        <View style={styles.flex}>
          <Text style={styles.sheetTitle}>{alert.firstName} t'attend</Text>
          {(alert.positionAgeMs ?? 0) > STALE_POSITION_MS ? (
            <Text style={text.error}>
              Position reçue il y a {Math.round(alert.positionAgeMs! / 60_000)} min : {alert.firstName} a pu bouger.
            </Text>
          ) : (
            <Text style={text.sub}>Ton arrivée est annoncée</Text>
          )}
        </View>
        <View style={styles.word}>
          <Text style={text.small}>Mot commun</Text>
          <Text style={styles.wordText}>{alert.codeWord}</Text>
        </View>
      </View>
      {callError && <Text style={text.error}>{callError}</Text>}
      <View style={styles.two}>
        <Button title="Appeler le 17" icon="call" kind="danger" onPress={() => openEmergency("17", setCallError)} style={styles.wide} />
        <Button title={received ? `Message (${received})` : "Message"} icon="chatbubble" kind="soft" onPress={onMessages} style={styles.flex} />
      </View>
    </>
  );
}

/** Trajet à pied jusqu'à la personne, recalculé si l'on s'en écarte. Ligne droite si la ville n'est pas couverte. */
function useWalkingRoute(from: LatLng | null, to: LatLng | null) {
  const [route, setRoute] = useState<{ key: string; path: LatLng[] } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const key = to ? `${to.lat.toFixed(4)},${to.lng.toFixed(4)}` : null;
  const current = route && route.key === key ? route.path : null;
  const offRoute = from && current ? nearestOnPath(densify(current), from).distance > OFF_ROUTE_METERS : false;
  const needed = from !== null && key !== null && failedKey !== key && (!current || offRoute);
  const ends = useRef({ from, to });
  ends.current = { from, to };

  useEffect(() => {
    if (!needed || !key) return;
    let cancelled = false;
    publicApi.route(ends.current.from!, ends.current.to!).then(
      (path) => !cancelled && setRoute({ key, path: [...path, ends.current.to!] }),
      () => !cancelled && setFailedKey(key),
    );
    return () => {
      cancelled = true;
    };
  }, [needed, key]);

  return useMemo(
    () => ({ path: current ?? (from && to ? [from, to] : []), onStreets: current !== null }),
    // La ligne droite suit la position ; le vrai trajet ne change qu'au recalcul.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, current ? null : from?.lat, current ? null : from?.lng, key],
  );
}

/** Ajoute des points tous les 20 m : sans cela, une longue rue droite passerait pour un écart. */
function densify(path: LatLng[]): LatLng[] {
  return path.flatMap((p, i) => {
    if (i === 0) return [p];
    const a = path[i - 1];
    const n = Math.max(1, Math.ceil(remainingDistance([a, p], a) / 20));
    return Array.from({ length: n }, (_, k) => ({ lat: a.lat + ((p.lat - a.lat) * (k + 1)) / n, lng: a.lng + ((p.lng - a.lng) * (k + 1)) / n }));
  });
}

function around(c: LatLng, meters: number): LatLng[] {
  const dLat = meters / 111_320;
  const dLng = dLat / Math.cos((c.lat * Math.PI) / 180);
  return [
    { lat: c.lat + dLat, lng: c.lng + dLng },
    { lat: c.lat - dLat, lng: c.lng - dLng },
  ];
}

function withinHours({ start, end }: Hours) {
  const h = new Date().getHours();
  return start === end || (start < end ? h >= start && h < end : h >= start || h < end);
}

function ago(date: string) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 1000));
  return seconds < 60 ? "Alerte lancée à l'instant" : `Alerte lancée il y a ${Math.floor(seconds / 60)} min`;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  dark: { color: colors.text },
  top: { position: "absolute", left: 12, right: 12, gap: 8 },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 17 },
  barTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  big: { fontSize: 27, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  status: { width: 13, height: 13, borderRadius: 7 },
  stop: { backgroundColor: colors.danger, borderRadius: 11, paddingVertical: 11, paddingHorizontal: 15 },
  stopText: { color: "#FFFFFF", fontSize: 17, fontWeight: "600" },
  problem: { backgroundColor: colors.danger, borderRadius: 12, padding: 11 },
  problemText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600", textAlign: "center" },
  controls: { position: "absolute", right: 12, gap: 10 },
  bottomLeft: { position: "absolute", left: 12, right: 76, gap: 10, alignItems: "flex-start" },
  legend: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 12, paddingHorizontal: 14 },
  legendText: { flexShrink: 1, fontSize: 15, lineHeight: 20, color: colors.text },
  sheet: { position: "absolute", left: 12, right: 12 },
  sheetBody: { padding: 17, gap: 11 },
  sheetTitle: { fontSize: 22, fontWeight: "700", color: colors.text },
  warning: { flexDirection: "row", gap: 10, backgroundColor: colors.surface, borderRadius: 14, padding: 12, alignItems: "center" },
  person: { flexDirection: "row", alignItems: "center", gap: 12 },
  word: { alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 12, paddingVertical: 7, paddingHorizontal: 13 },
  wordText: { fontSize: 19, fontWeight: "700", color: colors.primary, letterSpacing: 1 },
  two: { flexDirection: "row", gap: 10 },
  wide: { flex: 1.2 },
  halo: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,59,48,0.2)", alignItems: "center", justifyContent: "center" },
  ring: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  dot: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger },
});
