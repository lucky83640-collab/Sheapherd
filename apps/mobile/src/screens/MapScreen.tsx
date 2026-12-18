import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import MapView, { Polygon, Polyline } from "react-native-maps";
import { api, type Route, type Zone } from "../api";
import { colors, dangerColors } from "../theme";

const toCoord = (p: { lat: number; lng: number }) => ({ latitude: p.lat, longitude: p.lng });

export function MapScreen() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [route, setRoute] = useState<Route | null>(null);
  const [night, setNight] = useState(new Date().getHours() >= 20 || new Date().getHours() < 7);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .zones()
      .then(setZones)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Démo : itinéraire entre deux points du graphe d'exemple.
  const findRoute = () => {
    api.route("n1", "n4", night).then(setRoute).catch((e: Error) => setError(e.message));
  };

  return (
    <View style={styles.root}>
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={{ latitude: 43.2965, longitude: 5.377, latitudeDelta: 0.012, longitudeDelta: 0.012 }}
        showsUserLocation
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
      </MapView>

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
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  info: { color: colors.text },
  error: { color: colors.danger },
  button: { backgroundColor: colors.primary, borderRadius: 10, padding: 14, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "700" },
});
