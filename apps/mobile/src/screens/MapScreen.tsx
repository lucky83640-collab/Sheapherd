import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, Vibration, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapView, { Marker, Polyline, type LatLng as MapLatLng, type Region } from "react-native-maps";
import {
  ServerUnreachableError,
  api,
  type ItinerariesResponse,
  type LatLng,
  type RouteProfile,
  type VigilanceCell,
  type VigilanceResponse,
} from "../api";
import { Glass } from "../components/Glass";
import { MapControl } from "../components/MapControl";
import { SosSheet } from "../components/SosSheet";
import { NavBanner } from "../components/NavBanner";
import { ROUTE_COLORS, RoutePanel, formatDistance } from "../components/RoutePanel";
import { VigilanceLayer } from "../components/VigilanceLayer";
import { ZoneToast } from "../components/ZoneToast";
import { SearchBar } from "../components/SearchBar";
import type { Place } from "../geocoding";
import { RouteLandmarks } from "../components/RouteLandmarks";
import { UserLocationMarker } from "../components/UserLocationMarker";
import { distanceMeters, pointInPolygon } from "../geo";
import { useHelpAlert } from "../guardians/useHelpAlert";
import { useUserLocation } from "../location/useUserLocation";
import { ZoneWidget } from "../../modules/zone-widget";
import { profileOf } from "../navigation/guidance";
import { useGuidance } from "../navigation/useGuidance";
import { LOCATION_PRIVACY } from "../privacy";
import { SettingsSheet } from "../settings/SettingsSheet";
import { zoneAlert } from "../settings/settings";
import { useSettings } from "../settings/useSettings";
import { isNight } from "../sun";
import { useNow } from "../useNow";
import { VIEW_STYLE, boundsToLoad, pickLabels, type MapLabel } from "../zones";
import { colors, radius, shadow, noDataSolid, vigilanceSolid } from "../theme";

/** Avance prise sur la nuit pour choisir un trajet éclairé : une marche d'une demi-heure. */
const DUSK_MS = 30 * 60_000;
const toCoord = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

/** Région affichée tant qu'on n'a pas la position (démo : Vieux-Port, Marseille). */
const DEFAULT_REGION = { latitude: 43.2965, longitude: 5.377, latitudeDelta: 0.012, longitudeDelta: 0.012 };

/** off : carte libre. follow : la carte suit le point bleu. compass : elle suit et tourne avec la direction. */
type FollowMode = "off" | "follow" | "compass";

const FOLLOW_ZOOM = 17;
/**
 * Même cadrage pour Apple Plans, qui ignore `zoom` et attend la hauteur de la caméra (m).
 * Sans hauteur, la vue inclinée du mode boussole s'éloigne un peu plus à chaque position.
 */
const FOLLOW_ALTITUDE = { follow: 1000, compass: 500 };

/** Assez foncées pour un texte blanc lisible. */
const BANNER_COLORS = { neutral: "#0062CC", warning: "#D70015", good: "#1E7B34" } as const;

export function MapScreen() {
  const mapRef = useRef<MapView>(null);
  const insets = useSafeAreaInsets();
  const { settings, update: updateSettings } = useSettings();
  const showVigilance = settings.showZones;
  const [showSettings, setShowSettings] = useState(false);
  const [showSos, setShowSos] = useState(false);
  // Ici et non dans l'espace SOS : une alerte en cours continue d'être suivie quand on le referme.
  const help = useHelpAlert(showSos);
  /** Navigation en cours (après « Démarrer »). */
  const [navigating, setNavigating] = useState(false);
  /** Profil choisi au démarrage, gardé pour tous les recalculs. */
  const [navProfile, setNavProfile] = useState<RouteProfile>("recommande");
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [destinationLabel, setDestinationLabel] = useState<string | null>(null);
  const location = useUserLocation();
  const { position } = location;

  // Tient le widget à jour pendant que l'app est ouverte (sans effet si l'option n'est pas activée).
  useEffect(() => {
    if (position?.accuracy == null) return;
    void ZoneWidget?.update(position.lat, position.lng, position.accuracy, position.timestamp).catch(() => {});
  }, [position]);

  const [vigilance, setVigilance] = useState<VigilanceResponse | null>(null);
  /** Dernières cellules fines reçues : gardent le niveau « ici » quand on dézoome, sans rien demander de plus au serveur. */
  const [detail, setDetail] = useState<VigilanceCell[]>([]);
  const [selected, setSelected] = useState<VigilanceCell | null>(null);
  const [region, setRegion] = useState<Region>(DEFAULT_REGION);
  const [destination, setDestination] = useState<LatLng | null>(null);
  const [itineraries, setItineraries] = useState<ItinerariesResponse | null>(null);
  const [selectedRoute, setSelectedRoute] = useState(0);
  const [routing, setRouting] = useState(false);
  /** Départ utilisé quand la position n'est pas disponible : centre de la carte au moment de l'appui long. */
  const [fallbackOrigin, setFallbackOrigin] = useState<LatLng | null>(null);
  /** Jour ou nuit d'après le soleil, à l'endroit regardé pour les zones et au départ pour les trajets. */
  const now = useNow();
  const night = isNight(now, { lat: region.latitude, lng: region.longitude });
  const [error, setError] = useState<string | null>(null);
  /** Dernier chargement des zones impossible faute de serveur. */
  const [serverDown, setServerDown] = useState(false);
  const [retry, setRetry] = useState(0);
  /** Hauteur du bandeau du haut, pour afficher les alertes juste en dessous pendant la navigation. */
  const [topHeight, setTopHeight] = useState(0);
  const [loading, setLoading] = useState(false);
  const [follow, setFollow] = useState<FollowMode>("follow");
  const centeredOnce = useRef(false);
  /** Dernier mode appliqué à la caméra. */
  const framedMode = useRef<FollowMode | null>(null);

  // Charge les cellules de vigilance de la zone visible (attend que la carte soit immobile).
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .vigilance(boundsToLoad(region), night)
        .then((v) => {
          if (cancelled) return;
          setVigilance(v);
          if (v.kind === "cellule") setDetail(v.cells);
          // La zone choisie n'existe plus quand le découpage change.
          setSelected((c) => (c && v.cells.some((x) => x.h3 === c.h3) ? c : null));
          setError(null);
          setServerDown(false);
        })
        .catch((e: Error) => {
          if (cancelled) return;
          setError(e.message);
          setServerDown(e instanceof ServerUnreachableError);
        })
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [region, night, retry]);

  // Serveur injoignable : on réessaie de temps en temps, même si la carte ne bouge pas.
  useEffect(() => {
    if (!serverDown) return;
    const timer = setTimeout(() => setRetry((n) => n + 1), 15_000);
    return () => clearTimeout(timer);
  }, [serverDown, retry]);

  const cells = useMemo(() => vigilance?.cells ?? [], [vigilance]);
  const kind = vigilance?.kind ?? "cellule";
  const screen = useWindowDimensions();
  const labels = useMemo(
    () => pickLabels(kind, cells, vigilance?.hotSpots ?? [], region, screen),
    [kind, cells, vigilance, region, screen],
  );

  const zoomTo = useCallback((points: LatLng[]) => {
    setFollow("off");
    setSelected(null);
    mapRef.current?.fitToCoordinates(points.map(toCoord), {
      edgePadding: { top: 120, right: 40, bottom: 200, left: 40 },
      animated: true,
    });
  }, []);
  /** Toucher une ville signalée : on s'approche assez pour voir ses zones. */
  const onLabelPress = useCallback((l: MapLabel) => {
    if (l.level === null) return;
    const { lat, lng } = l.position;
    zoomTo([{ lat: lat - 0.03, lng: lng - 0.02 }, { lat: lat + 0.03, lng: lng + 0.02 }]);
  }, [zoomTo]);

  // La caméra suit l'utilisateur tant qu'il n'a pas déplacé la carte à la main.
  useEffect(() => {
    if (!position || !mapRef.current) return;
    if (follow === "off" && centeredOnce.current) return;
    const mode = follow === "compass" ? "compass" : "follow";
    // En mode boussole, le cadrage est fixe. Sinon, on ne le règle qu'en changeant de mode, pour garder le zoom choisi à la main.
    const reframe = mode === "compass" || framedMode.current !== mode;
    framedMode.current = mode;
    mapRef.current.animateCamera(
      {
        center: toCoord(position),
        heading: mode === "compass" ? position.heading ?? 0 : 0,
        pitch: mode === "compass" ? 45 : 0,
        ...(reframe ? { zoom: FOLLOW_ZOOM, altitude: FOLLOW_ALTITUDE[mode] } : {}),
      },
      { duration: centeredOnce.current ? 400 : 800 },
    );
    centeredOnce.current = true;
  }, [position, follow]);

  /** Cellule où se trouve l'utilisateur : toujours une cellule fine, jamais la moyenne d'une vue large. */
  const currentCell = useMemo(
    () => (position ? detail.find((c) => pointInPolygon(position, c.polygon)) : undefined),
    [position, detail],
  );

  const onLocatePress = () => {
    if (location.status !== "watching") return void location.start();
    // Le cadrage est refait par l'effet qui suit la position.
    framedMode.current = null;
    setFollow((f) => (f === "follow" ? "compass" : "follow"));
  };

  // Appui long sur la carte : destination. Départ : ma position, sinon le centre de la carte.
  const onLongPress = (coordinate: MapLatLng) => {
    setSelected(null);
    setDestination({ lat: coordinate.latitude, lng: coordinate.longitude });
    setDestinationLabel("Point choisi sur la carte");
    setFallbackOrigin({ lat: region.latitude, lng: region.longitude });
    setNavigating(false);
  };

  const onPickPlace = (place: Place) => {
    setSelected(null);
    setDestination(place.position);
    setDestinationLabel(place.label);
    setFallbackOrigin({ lat: region.latitude, lng: region.longitude });
    setNavigating(false);
  };

  const origin: LatLng | null = position ? { lat: position.lat, lng: position.lng } : fallbackOrigin;
  // Le départ n'est recalculé que si l'on s'est déplacé d'environ 50 m, pas à chaque position GPS.
  // Départ peu avant la nuit : une partie du trajet se fera dans le noir, l'éclairage compte déjà.
  const routeNight = origin ? isNight(now, origin) || isNight(new Date(now.getTime() + DUSK_MS), origin) : night;
  const originKey = origin ? `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}` : null;

  const navigatingRef = useRef(false);
  navigatingRef.current = navigating;

  useEffect(() => {
    // Pendant la navigation, on garde le tracé choisi : useGuidance le recalcule seulement en cas d'écart.
    if (!destination || !origin || navigating) return;
    let cancelled = false;
    setRouting(true);
    api
      .itineraries(origin, destination, routeNight)
      .then((r) => {
        // Une réponse demandée avant « Démarrer » ne doit pas remplacer le trajet que l'on suit.
        if (cancelled || navigatingRef.current) return;
        setItineraries(r);
        // Sélectionne d'office le tracé recommandé.
        setSelectedRoute(Math.max(0, r.routes.findIndex((x) => x.profiles.includes("recommande"))));
        setError(null);
        setFollow("off");
        mapRef.current?.fitToCoordinates(
          r.routes.flatMap((x) => x.positions.map(toCoord)),
          { edgePadding: { top: insets.top + 90, right: 70, bottom: 440, left: 40 }, animated: true },
        );
      })
      .catch((e: Error) => {
        if (cancelled || navigatingRef.current) return;
        setItineraries(null);
        setError(e.message);
      })
      .finally(() => !cancelled && setRouting(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, originKey, routeNight]);

  const clearRoute = () => {
    setDestination(null);
    setDestinationLabel(null);
    setItineraries(null);
    setNavigating(false);
  };

  const startNavigation = () => {
    if (activeRoute) setNavProfile(profileOf(activeRoute));
    setNavigating(true);
    if (location.status === "watching") setFollow("compass");
    else void location.start();
  };

  // Alerte façon notification quand le niveau de vigilance change sous nos pieds.
  const lastLevel = useRef<number | null>(null);
  useEffect(() => {
    if (!currentCell || currentCell.level === null) return;
    const prev = lastLevel.current;
    lastLevel.current = currentCell.level;
    const alert = zoneAlert(prev, currentCell.level, settings);
    if (!alert) return;
    const name = currentCell.quartier ?? currentCell.area;
    const place = name ? ` (${name})` : "";
    if (alert.kind === "enter") {
      setToast({ id: Date.now(), text: `Tu entres dans une zone de ${currentCell.label.toLowerCase()}${place}.` });
      if (alert.vibrate) Vibration.vibrate(400);
    } else {
      // Avec un seuil haut, on peut passer sous le seuil et rester dans une zone de vigilance.
      const text =
        currentCell.level >= 2
          ? `Tu es maintenant en ${currentCell.label.toLowerCase()}${place}.`
          : `Tu quittes la zone de vigilance${place}.`;
      setToast({ id: Date.now(), text });
    }
  }, [currentCell]);
  const following = follow !== "off" && location.status === "watching";
  const routes = itineraries?.routes ?? [];
  const activeRoute = routes[selectedRoute];
  const guidance = useGuidance({
    route: navigating && activeRoute ? activeRoute : null,
    position,
    destination,
    profile: navProfile,
    night: routeNight,
    onReroute: (response, index) => {
      const route = response.routes[index];
      setItineraries(response);
      setSelectedRoute(index);
      setServerDown(false);
      setToast({
        id: Date.now(),
        text: `Nouveau trajet : ${formatDistance(route.lengthMeters)}, ${route.durationMinutes} min.`,
      });
    },
  });
  // En navigation, le bandeau dit déjà que le serveur est injoignable.
  const shownError = navigating && serverDown ? null : error;
  const levelColor = currentCell?.level === null ? noDataSolid : vigilanceSolid[currentCell?.level ?? 0];

  // Arrivée : à moins de 25 m de la fin du trajet (et pas seulement à sa hauteur, dans une rue parallèle).
  const routeEnd = activeRoute?.positions[activeRoute.positions.length - 1];
  const arrived =
    navigating &&
    !!position &&
    !!routeEnd &&
    distanceMeters(position, routeEnd) < 25 &&
    (guidance.progress?.remaining ?? Infinity) < 40;
  useEffect(() => {
    if (arrived) {
      setToast({ id: Date.now(), text: "Tu es arrivé·e à destination." });
      clearRoute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  return (
    <View style={styles.root}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={DEFAULT_REGION}
        showsCompass={false}
        showsMyLocationButton={false}
        showsPointsOfInterests={false}
        toolbarEnabled={false}
        onPanDrag={() => setFollow("off")}
        onRegionChangeComplete={setRegion}
        onPress={() => setSelected(null)}
        onLongPress={(e) => onLongPress(e.nativeEvent.coordinate)}
      >
        {showVigilance && (
          <VigilanceLayer
            kind={kind}
            cells={cells}
            labels={labels}
            selectedId={selected?.h3 ?? null}
            onSelect={setSelected}
            onLabelPress={onLabelPress}
          />
        )}
        {routes.map((r, i) =>
          // En navigation, seul le trajet suivi reste à l'écran.
          i === selectedRoute || navigating ? null : (
            <Polyline
              key={r.profile}
              coordinates={r.positions.map(toCoord)}
              strokeColor="rgba(107,107,118,0.5)"
              strokeWidth={5}
              tappable
              onPress={() => setSelectedRoute(i)}
              zIndex={2}
            />
          ),
        )}
        {activeRoute && (
          <>
            {/* Liseré blanc sous le tracé pour qu'il ressorte sur la carte. */}
            <Polyline coordinates={activeRoute.positions.map(toCoord)} strokeColor="#FFFFFF" strokeWidth={10} zIndex={3} />
            <Polyline
              coordinates={activeRoute.positions.map(toCoord)}
              strokeColor={ROUTE_COLORS[activeRoute.profile]}
              strokeWidth={6}
              zIndex={4}
            />
          </>
        )}
        {activeRoute && <RouteLandmarks route={activeRoute} region={region} />}
        {activeRoute?.worst && (
          <Polyline
            coordinates={activeRoute.worst.positions.map(toCoord)}
            strokeColor="#F59E0B"
            strokeWidth={6}
            lineDashPattern={[8, 6]}
            zIndex={5}
          />
        )}
        {destination && (
          <Marker coordinate={toCoord(destination)} anchor={{ x: 0.5, y: 1 }} title={destinationLabel ?? "Destination"}>
            <View style={styles.pin}>
              <Ionicons name="flag" size={16} color="#FFFFFF" />
            </View>
            <View style={styles.pinTip} />
          </Marker>
        )}
        {position && <UserLocationMarker position={position} />}
      </MapView>

      {/* En haut : « Où aller ? », ou le bandeau de navigation. */}
      <View
        style={[styles.top, { top: insets.top + 8 }]}
        pointerEvents="box-none"
        onLayout={(e) => setTopHeight(e.nativeEvent.layout.height)}
      >
        {navigating && activeRoute ? (
          <NavBanner
            status={guidance.status}
            serverDown={serverDown}
            next={guidance.next}
            remaining={guidance.progress?.remaining ?? null}
            onStop={clearRoute}
          />
        ) : (
          <SearchBar
            dotColor={levelColor}
            near={origin ?? undefined}
            destinationLabel={destination ? destinationLabel : null}
            onPick={onPickPlace}
            onClear={clearRoute}
          />
        )}
        {help.banner && (
          <Pressable
            style={[styles.alertBanner, { backgroundColor: BANNER_COLORS[help.banner.tone] }]}
            onPress={() => setShowSos(true)}
            accessibilityRole="button"
            accessibilityLiveRegion="assertive"
            accessibilityHint="Ouvre l'espace SOS"
          >
            <Text style={styles.alertBannerText}>{help.banner.text}</Text>
            <Text style={styles.alertBannerOpen}>Ouvrir</Text>
          </Pressable>
        )}
        {location.status !== "watching" && location.status !== "requesting" && (
          <LocationConsentCard
            status={location.status}
            onAccept={location.start}
            onOpenSettings={location.openSettings}
          />
        )}
      </View>

      <ZoneToast message={toast} top={navigating ? insets.top + topHeight + 16 : insets.top + 4} />

      {/* En bas : légende à gauche, boutons à droite ; au-dessus, la carte des trajets ou d'une zone. */}
      <View style={[styles.bottom, { bottom: insets.bottom + 8 }]} pointerEvents="box-none">
        <View style={styles.bottomRow} pointerEvents="box-none">
          {settings.showLegend && !selected && !(itineraries && routes.length > 0 && !navigating) ? (
            <Glass>
              <View style={styles.legend}>
                <LegendRow color={colors.walker} label="Ma position" />
                {currentCell && position ? (
                  <LegendRow
                    color={levelColor}
                    label={`Ici : ${currentCell.label.replace("Vigilance ", "").toLowerCase()}`}
                  />
                ) : null}
                {showVigilance && (
                  <>
                    {VIEW_STYLE[kind].legend && <Text style={styles.legendTitle}>{VIEW_STYLE[kind].legend}</Text>}
                    <LegendRow color={vigilanceSolid[0]} label="Vigilance habituelle" />
                    <LegendRow color={vigilanceSolid[1]} label="Vigilance légère" />
                    <LegendRow color={vigilanceSolid[2]} label="Vigilance modérée" />
                    <LegendRow color={vigilanceSolid[3]} label="Vigilance élevée" />
                    <LegendRow color={vigilanceSolid[4]} label="Vigilance très élevée" />
                    {cells.some((c) => c.level === null) && <LegendRow color={noDataSolid} label="Pas de données" />}
                  </>
                )}
                {activeRoute && <LegendRow color={ROUTE_COLORS[activeRoute.profile]} label={activeRoute.label} />}
                {showVigilance && labels.some((l) => l.level !== null) && (
                  <View style={styles.legendItem}>
                    <View style={styles.legendCity}>
                      <View style={[styles.legendDot, { backgroundColor: vigilanceSolid[3] }]} />
                    </View>
                    <Text style={styles.legendText}>Ville avec des zones élevées</Text>
                  </View>
                )}
                {showVigilance && !loading && !error && vigilance && cells.length === 0 && (
                  <Text style={styles.legendHint}>Pas de zones ici : Shepherd couvre la France</Text>
                )}
                {(loading || routing) && <ActivityIndicator size="small" color={colors.primary} />}
              </View>
            </Glass>
          ) : (
            <View />
          )}
          <Pressable
            style={({ pressed }) => [styles.sos, pressed && styles.sosPressed]}
            onPress={() => setShowSos(true)}
            accessibilityRole="button"
            accessibilityLabel="SOS : appels d'urgence et abonnement"
          >
            <Text style={styles.sosText}>SOS</Text>
          </Pressable>
          <View style={styles.ctrls}>
            <MapControl
              primary
              icon={follow === "compass" ? "compass" : following ? "navigate" : "navigate-outline"}
              label={follow === "compass" ? "Suivre ma position sans boussole" : "Me recentrer"}
              busy={location.status === "requesting"}
              onPress={onLocatePress}
            />
            {navigating ? (
              <MapControl icon="close" label="Arrêter la navigation" onPress={clearRoute} />
            ) : (
              <MapControl
                icon={showVigilance ? "layers" : "layers-outline"}
                label={showVigilance ? "Masquer les zones de vigilance" : "Afficher les zones de vigilance"}
                selected={showVigilance}
                onPress={() => updateSettings({ showZones: !showVigilance })}
              />
            )}
            <MapControl icon="settings-sharp" label="Réglages" onPress={() => setShowSettings(true)} />
          </View>
        </View>

        {(selected || (itineraries && routes.length > 0 && !navigating) || shownError) && (
          <Glass rounded={22} style={styles.card}>
            <View style={styles.cardInner}>
              {selected ? (
                <CellDetails cell={selected} response={vigilance} onClose={() => setSelected(null)} onZoom={() => zoomTo(selected.polygon)} />
              ) : itineraries && routes.length > 0 && !navigating ? (
                <RoutePanel
                  routes={routes}
                  selected={selectedRoute}
                  onSelect={setSelectedRoute}
                  onClose={clearRoute}
                  onStart={startNavigation}
                  attribution={itineraries.attribution}
                  night={routeNight}
                />
              ) : null}
              {shownError && <Text style={styles.error}>{shownError}</Text>}
            </View>
          </Glass>
        )}
      </View>

      <SettingsSheet
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        settings={settings}
        onChange={updateSettings}
        sources={vigilance?.sources ?? null}
        onAskLocation={location.start}
      />
      <SosSheet visible={showSos} onClose={() => setShowSos(false)} help={help} position={position} />
    </View>
  );
}

function LegendRow({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function CellDetails({
  cell,
  response,
  onClose,
  onZoom,
}: {
  cell: VigilanceCell;
  response: VigilanceResponse | null;
  onClose: () => void;
  onZoom: () => void;
}) {
  const wide = response !== null && response.kind !== "cellule";
  return (
    <View style={styles.details}>
      <View style={styles.row}>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: cell.level === null ? noDataSolid : vigilanceSolid[cell.level] }]} />
          <Text style={styles.detailsTitle}>{cell.label}</Text>
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={10}>
          <Text style={styles.muted}>✕</Text>
        </Pressable>
      </View>
      <Text style={styles.muted}>
        {[cell.quartier, cell.area, wide ? VIEW_STYLE[response.kind].scope : null, response?.night ? "de nuit" : "de jour"].filter(Boolean).join(" · ")}
      </Text>
      {cell.factors.map((f) => (
        <Text key={f.label} style={styles.info}>
          {f.effect > 1 ? "▲" : f.effect < 1 ? "▼" : "•"} {f.label}
        </Text>
      ))}
      {wide && cell.highShare !== null && (
        <Text style={styles.info}>
          {cell.highShare === 0
            ? "• Aucune activité en zone élevée"
            : `• ${cell.highShare} % de l'activité (commerces, bureaux…) est en zone élevée ou très élevée`}
        </Text>
      )}
      {wide && (
        <Pressable style={styles.button} onPress={onZoom} accessibilityRole="button">
          <Text style={styles.buttonText}>Voir de plus près</Text>
        </Pressable>
      )}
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
    <Glass rounded={22}>
    <View style={styles.consent}>
      <Text style={styles.consentTitle}>
        {off ? "La localisation est désactivée" : "Afficher ta position sur la carte ?"}
      </Text>
      <Text style={styles.consentText}>
        {off
          ? "Active la localisation dans les réglages du téléphone pour voir où tu es."
          : LOCATION_PRIVACY}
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
    </Glass>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { position: "absolute", left: 10, right: 10, gap: 8 },
  bottom: { position: "absolute", left: 10, right: 10, gap: 10 },
  bottomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  sos: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.danger,
    borderWidth: 4,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    ...shadow,
  },
  alertBanner: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.card, padding: 14, ...shadow },
  alertBannerText: { flex: 1, color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  alertBannerOpen: { color: "#FFFFFF", fontSize: 16, fontWeight: "600", textDecorationLine: "underline" },
  sosPressed: { opacity: 0.8 },
  sosText: { color: "#FFFFFF", fontSize: 21, fontWeight: "800" },
  ctrls: { gap: 9 },
  legend: { padding: 12, gap: 6, maxWidth: 220 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: colors.text, fontSize: 13 },
  legendTitle: { color: colors.text, fontSize: 13, fontWeight: "600" },
  legendCity: { padding: 2, marginLeft: -2, borderRadius: 8, backgroundColor: "#FFFFFF" },
  legendHint: { color: colors.muted, fontSize: 12 },
  card: {},
  cardInner: { padding: 16, gap: 8 },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: "#FFFFFF",
  },
  pinTip: {
    alignSelf: "center",
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 8,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: colors.primary,
    marginTop: -2,
  },
  consent: { padding: 16, gap: 10 },
  consentTitle: { color: colors.text, fontSize: 17, fontWeight: "700" },
  consentText: { color: colors.muted, lineHeight: 20 },
  consentHint: { color: colors.muted, fontSize: 12, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  info: { color: colors.text },
  muted: { color: colors.muted },
  legendSwatch: { width: 12, height: 12, borderRadius: 6 },
  details: { gap: 6 },
  detailsTitle: { color: colors.text, fontSize: 20, fontWeight: "700" },
  sourcesTitle: { color: colors.text, fontWeight: "600", marginTop: 4 },
  source: { color: colors.muted, fontSize: 12 },
  link: { textDecorationLine: "underline" },
  disclaimer: { color: colors.muted, fontSize: 11, fontStyle: "italic" },
  error: { color: colors.danger },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: 13, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 17 },
});
