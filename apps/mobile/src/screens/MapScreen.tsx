import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import MapView, { Marker, Polygon, Polyline, type LatLng as MapLatLng, type Region } from "react-native-maps";
import { api, type ItinerariesResponse, type LatLng, type VigilanceCell, type VigilanceResponse } from "../api";
import { ROUTE_COLORS, RoutePanel } from "../components/RoutePanel";
import { UserLocationMarker } from "../components/UserLocationMarker";
import { pointInPolygon } from "../geo";
import { useUserLocation } from "../location/useUserLocation";
import { colors, vigilanceFill, vigilanceSolid } from "../theme";

const toCoord = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

/** Région affichée tant qu'on n'a pas la position (démo : Vieux-Port, Marseille). */
const DEFAULT_REGION = { latitude: 43.2965, longitude: 5.377, latitudeDelta: 0.012, longitudeDelta: 0.012 };

/** off : carte libre. follow : la carte suit le point bleu. compass : elle suit et tourne avec la direction. */
type FollowMode = "off" | "follow" | "compass";

const FOLLOW_ZOOM = 17;
/** Au-delà de ce zoom arrière, on n'affiche plus la grille (trop de cellules). */
const MAX_GRID_DELTA = 0.06;

export function MapScreen() {
  const mapRef = useRef<MapView>(null);
  const location = useUserLocation();
  const { position } = location;

  const [vigilance, setVigilance] = useState<VigilanceResponse | null>(null);
  const [selected, setSelected] = useState<VigilanceCell | null>(null);
  const [region, setRegion] = useState<Region>(DEFAULT_REGION);
  const [destination, setDestination] = useState<LatLng | null>(null);
  const [itineraries, setItineraries] = useState<ItinerariesResponse | null>(null);
  const [selectedRoute, setSelectedRoute] = useState(0);
  const [routing, setRouting] = useState(false);
  /** Départ utilisé quand la position n'est pas disponible : centre de la carte au moment de l'appui long. */
  const [fallbackOrigin, setFallbackOrigin] = useState<LatLng | null>(null);
  const [night, setNight] = useState(new Date().getHours() >= 20 || new Date().getHours() < 7);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [follow, setFollow] = useState<FollowMode>("follow");
  const centeredOnce = useRef(false);

  const tooFar = region.latitudeDelta > MAX_GRID_DELTA;

  // Charge les cellules de vigilance de la zone visible (attend que la carte soit immobile).
  useEffect(() => {
    if (tooFar) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      const bbox = {
        south: region.latitude - region.latitudeDelta / 2,
        north: region.latitude + region.latitudeDelta / 2,
        west: region.longitude - region.longitudeDelta / 2,
        east: region.longitude + region.longitudeDelta / 2,
      };
      api
        .vigilance(bbox, night)
        .then((v) => {
          if (cancelled) return;
          setVigilance(v);
          setError(null);
        })
        .catch((e: Error) => !cancelled && setError(e.message))
        .finally(() => !cancelled && setLoading(false));
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [region, night, tooFar]);

  const cells = useMemo(() => (tooFar ? [] : vigilance?.cells ?? []), [tooFar, vigilance]);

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

  /** Cellule de vigilance où se trouve l'utilisateur. */
  const currentCell = useMemo(
    () => (position ? vigilance?.cells.find((c) => pointInPolygon(position, c.polygon)) : undefined),
    [position, vigilance],
  );

  const onLocatePress = () => {
    if (location.status !== "watching") return void location.start();
    setFollow((f) => (f === "follow" ? "compass" : "follow"));
    if (position) {
      mapRef.current?.animateCamera({ center: toCoord(position), zoom: FOLLOW_ZOOM }, { duration: 400 });
    }
  };

  // Appui long sur la carte : destination. Départ : ma position, sinon le centre de la carte.
  const onLongPress = (coordinate: MapLatLng) => {
    setSelected(null);
    setDestination({ lat: coordinate.latitude, lng: coordinate.longitude });
    setFallbackOrigin({ lat: region.latitude, lng: region.longitude });
  };

  const origin: LatLng | null = position ? { lat: position.lat, lng: position.lng } : fallbackOrigin;
  // Le départ n'est recalculé que si l'on s'est déplacé d'environ 50 m, pas à chaque position GPS.
  const originKey = origin ? `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}` : null;

  useEffect(() => {
    if (!destination || !origin) return;
    let cancelled = false;
    setRouting(true);
    api
      .itineraries(origin, destination, night)
      .then((r) => {
        if (cancelled) return;
        setItineraries(r);
        // Sélectionne d'office le tracé recommandé.
        setSelectedRoute(Math.max(0, r.routes.findIndex((x) => x.profiles.includes("recommande"))));
        setError(null);
        setFollow("off");
        mapRef.current?.fitToCoordinates(
          r.routes.flatMap((x) => x.positions.map(toCoord)),
          { edgePadding: { top: 80, right: 40, bottom: 320, left: 40 }, animated: true },
        );
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setItineraries(null);
        setError(e.message);
      })
      .finally(() => !cancelled && setRouting(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, originKey, night]);

  const clearRoute = () => {
    setDestination(null);
    setItineraries(null);
  };
  const routes = itineraries?.routes ?? [];
  const activeRoute = routes[selectedRoute];

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_REGION}
        showsCompass
        showsMyLocationButton={false}
        onPanDrag={() => setFollow("off")}
        onRegionChangeComplete={setRegion}
        onPress={() => setSelected(null)}
        onLongPress={(e) => onLongPress(e.nativeEvent.coordinate)}
      >
        {cells
          .filter((c) => c.level > 0)
          .map((c) => (
            <Polygon
              key={c.h3}
              coordinates={c.polygon.map(toCoord)}
              fillColor={vigilanceFill[c.level]}
              strokeColor={selected?.h3 === c.h3 ? colors.text : "rgba(0,0,0,0.08)"}
              strokeWidth={selected?.h3 === c.h3 ? 2 : 1}
              tappable
              onPress={() => setSelected(c)}
            />
          ))}
        {routes.map((r, i) =>
          i === selectedRoute ? null : (
            <Polyline
              key={r.profile}
              coordinates={r.positions.map(toCoord)}
              strokeColor="rgba(107,107,118,0.55)"
              strokeWidth={4}
              tappable
              onPress={() => setSelectedRoute(i)}
              zIndex={2}
            />
          ),
        )}
        {activeRoute && (
          <Polyline
            coordinates={activeRoute.positions.map(toCoord)}
            strokeColor={ROUTE_COLORS[activeRoute.profile]}
            strokeWidth={6}
            zIndex={3}
          />
        )}
        {activeRoute?.worst && (
          <Polyline
            coordinates={activeRoute.worst.positions.map(toCoord)}
            strokeColor="#F59E0B"
            strokeWidth={6}
            lineDashPattern={[8, 6]}
            zIndex={4}
          />
        )}
        {destination && <Marker coordinate={toCoord(destination)} title="Destination" pinColor={colors.primary} />}
        {position && <UserLocationMarker position={position} />}
      </MapView>

      {position && (
        <View style={styles.zoneBanner} accessibilityLiveRegion="polite">
          <View style={[styles.zoneDot, { backgroundColor: vigilanceSolid[currentCell?.level ?? 0] }]} />
          <Text style={styles.zoneText}>
            {currentCell
              ? `${currentCell.quartier ?? "Ici"} : ${currentCell.label.toLowerCase()}`
              : "Pas de niveau connu ici"}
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
        {selected ? (
          <CellDetails cell={selected} response={vigilance} onClose={() => setSelected(null)} />
        ) : itineraries && routes.length > 0 ? (
          <RoutePanel
            routes={routes}
            selected={selectedRoute}
            onSelect={setSelectedRoute}
            onClose={clearRoute}
            attribution={itineraries.attribution}
          />
        ) : (
          <>
            <Legend demo={vigilance?.demo ?? false} tooFar={tooFar} loading={loading} />
            <Text style={styles.muted}>
              {routing ? "Calcul des itinéraires…" : "Appui long sur la carte pour choisir où aller."}
            </Text>
          </>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.row}>
          <Text style={styles.info}>Mode nuit</Text>
          <Switch value={night} onValueChange={setNight} />
        </View>
      </View>
    </View>
  );
}

function Legend({ demo, tooFar, loading }: { demo: boolean; tooFar: boolean; loading: boolean }) {
  if (tooFar) return <Text style={styles.muted}>Zoome sur la carte pour voir les niveaux de vigilance.</Text>;
  return (
    <View style={styles.legend}>
      {[1, 2, 3, 4].map((l) => (
        <View key={l} style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: vigilanceSolid[l] }]} />
          <Text style={styles.legendText}>{["", "Légère", "Modérée", "Élevée", "Très élevée"][l]}</Text>
        </View>
      ))}
      {loading && <ActivityIndicator size="small" />}
      {demo && <Text style={styles.demoTag}>Données de démo</Text>}
    </View>
  );
}

function CellDetails({
  cell,
  response,
  onClose,
}: {
  cell: VigilanceCell;
  response: VigilanceResponse | null;
  onClose: () => void;
}) {
  return (
    <View style={styles.details}>
      <View style={styles.row}>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: vigilanceSolid[cell.level] }]} />
          <Text style={styles.detailsTitle}>{cell.label}</Text>
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={10}>
          <Text style={styles.muted}>✕</Text>
        </Pressable>
      </View>
      <Text style={styles.muted}>
        {[cell.quartier, cell.area, response?.night ? "de nuit" : "de jour"].filter(Boolean).join(" · ")}
      </Text>
      {cell.factors.map((f) => (
        <Text key={f.label} style={styles.info}>
          {f.effect > 1 ? "▲" : f.effect < 1 ? "▼" : "•"} {f.label}
        </Text>
      ))}
      <Text style={styles.sourcesTitle}>Sources</Text>
      {response?.sources.map((s) => (
        <Text
          key={s.label}
          style={[styles.source, s.url ? styles.link : null]}
          onPress={s.url ? () => Linking.openURL(s.url!) : undefined}
        >
          {s.label}
          {s.demo ? " (démo)" : ""}
        </Text>
      ))}
      <Text style={styles.disclaimer}>
        Un niveau de vigilance décrit un lieu à un moment, pas les personnes qui y vivent.
      </Text>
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
  muted: { color: colors.muted },
  legend: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendSwatch: { width: 12, height: 12, borderRadius: 3 },
  legendText: { color: colors.text, fontSize: 12 },
  demoTag: {
    fontSize: 11,
    color: colors.muted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  details: { gap: 6 },
  detailsTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  sourcesTitle: { color: colors.text, fontWeight: "600", marginTop: 4 },
  source: { color: colors.muted, fontSize: 12 },
  link: { textDecorationLine: "underline" },
  disclaimer: { color: colors.muted, fontSize: 11, fontStyle: "italic" },
  error: { color: colors.danger },
  button: { backgroundColor: colors.primary, borderRadius: 10, padding: 14, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "700" },
});
