import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import MapView, { Polygon, Polyline } from "react-native-maps";
import { api, type Route, type Zone } from "../api";
import { UserLocationMarker } from "../components/UserLocationMarker";
import { pointInPolygon } from "../geo";
import { useUserLocation } from "../location/useUserLocation";
import { colors, dangerColors } from "../theme";

const toCoord = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

/** Région affichée tant qu'on n'a pas la position (démo : Vieux-Port, Marseille). */
const DEFAULT_REGION = { latitude: 43.2965, longitude: 5.377, latitudeDelta: 0.012, longitudeDelta: 0.012 };

/** off : carte libre. follow : la carte suit le point bleu. compass : elle suit et tourne avec la direction. */
type FollowMode = "off" | "follow" | "compass";

const FOLLOW_ZOOM = 17;

export function MapScreen() {
  const mapRef = useRef<MapView>(null);
  const location = useUserLocation();
  const { position } = location;

  const [zones, setZones] = useState<Zone[]>([]);
  const [route, setRoute] = useState<Route | null>(null);
  const [night, setNight] = useState(new Date().getHours() >= 20 || new Date().getHours() < 7);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [follow, setFollow] = useState<FollowMode>("follow");
  const centeredOnce = useRef(false);

  useEffect(() => {
    api
      .zones()
      .then(setZones)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // La caméra suit l'utilisateur tant qu'il n'a pas déplacé la carte à la main.
  useEffect(() => {
    if (!position || !mapRef.current) return;
    if (follow === "off" && centeredOnce.current) return;
    mapRef.current.animateCamera(
      {
        center: toCoord(position),
        heading: follow === "compass" ? position.heading ?? 0 : 0,
        pitch: follow === "compass" ? 45 : 0,
        ...(centeredOnce.current ? {} : { zoom: FOLLOW_ZOOM }),
      },
      { duration: centeredOnce.current ? 400 : 800 },
    );
    centeredOnce.current = true;
  }, [position, follow]);

  /** Zone de vigilance où se trouve l'utilisateur (la plus élevée si plusieurs se chevauchent). */
  const currentZone = useMemo(() => {
    if (!position) return undefined;
    return zones
      .filter((z) => pointInPolygon(position, z.polygon))
      .sort((a, b) => b.dangerLevel - a.dangerLevel)[0];
  }, [position, zones]);

  const onLocatePress = () => {
    if (location.status !== "watching") return void location.start();
    setFollow((f) => (f === "follow" ? "compass" : "follow"));
    if (position) {
      mapRef.current?.animateCamera({ center: toCoord(position), zoom: FOLLOW_ZOOM }, { duration: 400 });
    }
  };

  // Démo : itinéraire entre deux points du graphe d'exemple.
  const findRoute = () => {
    api.route("n1", "n4", night).then(setRoute).catch((e: Error) => setError(e.message));
  };

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_REGION}
        showsCompass
        showsMyLocationButton={false}
        onPanDrag={() => setFollow("off")}
      >
        {zones.map((z) => (
          <Polygon
            key={z.id}
            coordinates={z.polygon.map(toCoord)}
            fillColor={dangerColors[z.dangerLevel]}
            strokeColor="rgba(0,0,0,0.2)"
          />
        ))}
        {route && <Polyline coordinates={route.positions.map(toCoord)} strokeColor={colors.primary} strokeWidth={5} />}
        {position && <UserLocationMarker position={position} />}
      </MapView>

      {position && (
        <View style={styles.zoneBanner} accessibilityLiveRegion="polite">
          <View style={[styles.zoneDot, { backgroundColor: currentZone ? dangerColors[currentZone.dangerLevel] : dangerColors[0] }]} />
          <Text style={styles.zoneText}>
            {currentZone ? `${currentZone.name} · ${currentZone.label}` : "Pas de zone signalée ici"}
          </Text>
        </View>
      )}

      {location.status !== "watching" && location.status !== "requesting" && (
        <LocationConsentCard
          status={location.status}
          onAccept={location.start}
          onOpenSettings={location.openSettings}
        />
      )}

      <Pressable
        style={[styles.locateButton, follow !== "off" && location.status === "watching" && styles.locateActive]}
        onPress={onLocatePress}
        accessibilityRole="button"
        accessibilityLabel={follow === "compass" ? "Suivre ma position sans boussole" : "Me recentrer"}
      >
        {location.status === "requesting" ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={[styles.locateIcon, follow !== "off" && location.status === "watching" && styles.locateIconActive]}>
            {follow === "compass" ? "⬆" : "◎"}
          </Text>
        )}
      </Pressable>

      <View style={styles.panel}>
        {loading && <ActivityIndicator />}
        {error && <Text style={styles.error}>{error}</Text>}
        {route && (
          <Text style={styles.info}>
            Itinéraire sûr : {Math.round(route.lengthMeters)} m, sécurité {route.safetyScore}/100
          </Text>
        )}
        <View style={styles.row}>
          <Text style={styles.info}>Mode nuit</Text>
          <Switch value={night} onValueChange={setNight} />
        </View>
        <Pressable style={styles.button} onPress={findRoute} accessibilityRole="button">
          <Text style={styles.buttonText}>Trouver l'itinéraire le plus sûr</Text>
        </Pressable>
      </View>
    </View>
  );
}

function LocationConsentCard({
  status,
  onAccept,
  onOpenSettings,
}: {
  status: ReturnType<typeof useUserLocation>["status"];
  onAccept: () => void;
  onOpenSettings: () => void;
}) {
  const blocked = status === "blocked";
  const off = status === "unavailable";
  return (
    <View style={styles.consent}>
      <Text style={styles.consentTitle}>
        {off ? "La localisation est désactivée" : "Afficher ta position sur la carte ?"}
      </Text>
      <Text style={styles.consentText}>
        {off
          ? "Active la localisation dans les réglages du téléphone pour voir où tu es."
          : "Sheapherd utilise ta position uniquement pendant que l'app est ouverte, pour te montrer les zones autour de toi. Elle reste sur ton téléphone : elle n'est ni envoyée ni enregistrée, sauf si tu déclenches un SOS ou un signalement."}
      </Text>
      <Pressable
        style={styles.button}
        onPress={blocked || off ? onOpenSettings : onAccept}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>{blocked || off ? "Ouvrir les réglages" : "Activer ma position"}</Text>
      </Pressable>
      {status === "denied" && <Text style={styles.consentHint}>Tu peux continuer sans : la carte reste utilisable.</Text>}
    </View>
  );
}

const shadow = {
  shadowColor: "#000",
  shadowOpacity: 0.15,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 4,
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  panel: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: colors.background,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    ...shadow,
  },
  zoneBanner: {
    position: "absolute",
    top: 12,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.background,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    ...shadow,
  },
  zoneDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: "rgba(0,0,0,0.25)" },
  zoneText: { color: colors.text, fontWeight: "600" },
  consent: {
    position: "absolute",
    top: 12,
    left: 12,
    right: 12,
    backgroundColor: colors.background,
    borderRadius: 14,
    padding: 16,
    gap: 10,
    ...shadow,
  },
  consentTitle: { color: colors.text, fontSize: 17, fontWeight: "700" },
  consentText: { color: colors.muted, lineHeight: 20 },
  consentHint: { color: colors.muted, fontSize: 12, textAlign: "center" },
  locateButton: {
    position: "absolute",
    right: 16,
    bottom: 190,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    ...shadow,
  },
  locateActive: { borderWidth: 2, borderColor: colors.primary },
  locateIcon: { fontSize: 22, color: colors.muted },
  locateIconActive: { color: colors.primary },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  info: { color: colors.text },
  error: { color: colors.danger },
  button: { backgroundColor: colors.primary, borderRadius: 10, padding: 14, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "700" },
});
