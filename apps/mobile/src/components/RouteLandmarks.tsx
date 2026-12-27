import { Ionicons } from "@expo/vector-icons";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Circle, Marker, type Region } from "react-native-maps";
import type { LatLng, PlannedRoute } from "../api";

/** Au-delà, la carte ralentit et les points se touchent : on attend que l'on zoome. */
const MAX_LAMPS = 400;
const MAX_CAMERAS = 60;
/** Hauteur de carte (degrés, ~900 m) au-delà de laquelle les icônes de caméra se touchent et cachent le trajet : simples points. */
const CAMERA_ICON_MAX_DELTA = 0.008;

const inside = (r: Region) => (p: LatLng) =>
  Math.abs(p.lat - r.latitude) <= r.latitudeDelta * 0.6 && Math.abs(p.lng - r.longitude) <= r.longitudeDelta * 0.6;

/** Lampadaires (points jaunes) et caméras connus le long du trajet choisi. */
export const RouteLandmarks = memo(function RouteLandmarks({ route, region }: { route: PlannedRoute; region: Region }) {
  const lamps = (route.lampPositions ?? []).filter(inside(region));
  const cameras = (route.cameraPositions ?? []).filter(inside(region));
  // Rayon en mètres : environ 3 points d'écran, quel que soit le zoom.
  const radius = Math.min(12, Math.max(1.5, region.latitudeDelta * 450));
  const icons = region.latitudeDelta <= CAMERA_ICON_MAX_DELTA;
  return (
    <>
      {lamps.length <= MAX_LAMPS &&
        lamps.map((p) => (
          <Circle
            key={`l${p.lat},${p.lng}`}
            center={{ latitude: p.lat, longitude: p.lng }}
            radius={radius}
            fillColor="#FFCC00"
            strokeColor="#8A6D00"
            strokeWidth={0.5}
            zIndex={6}
          />
        ))}
      {cameras.length <= MAX_CAMERAS &&
        cameras.map((p) => (
          <Marker
            // L'aspect du repère est figé (tracksViewChanges) : la clé change avec lui pour le redessiner.
            key={`${icons ? "c" : "d"}${p.lat},${p.lng}`}
            coordinate={{ latitude: p.lat, longitude: p.lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            title="Caméra de voie publique"
            tracksViewChanges={false}
          >
            {icons ? (
              <View style={styles.camera}>
                <Ionicons name="videocam" size={11} color="#FFFFFF" />
              </View>
            ) : (
              <View style={styles.cameraDot} />
            )}
          </Marker>
        ))}
    </>
  );
});

const styles = StyleSheet.create({
  camera: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#5856D6",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },
  cameraDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#5856D6", borderWidth: 1, borderColor: "#FFFFFF" },
});
