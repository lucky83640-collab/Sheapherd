import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { PlannedRoute } from "../api";
import { colors, outline, radius } from "../theme";

const ROUTE_COLORS: Record<PlannedRoute["profile"], string> = {
  rapide: "#8F8A87",
  equilibre: "#4A5560",
  recommande: colors.primary,
};

/** Un même tracé peut répondre à plusieurs profils : s'il est recommandé, il en prend la couleur. */
export const routeColor = (r: PlannedRoute) =>
  ROUTE_COLORS[r.profiles.includes("recommande") ? "recommande" : r.profile];

export const formatDistance = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;

/** Liste des trajets proposés (distance, durée, éclairage) et bouton Démarrer. */
export function RoutePanel({
  routes,
  selected,
  onSelect,
  onClose,
  onStart,
  attribution,
  night,
}: {
  routes: PlannedRoute[];
  selected: number;
  onSelect: (i: number) => void;
  onClose: () => void;
  onStart: () => void;
  attribution: string;
  night: boolean;
}) {
  const route = routes[selected];
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Trajets à pied</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer les trajets" hitSlop={10}>
          <Ionicons name="close-circle" size={26} color={colors.steelDark} />
        </Pressable>
      </View>
      {routes.map((r, i) => {
        const active = i === selected;
        return (
          <Pressable
            key={r.profile}
            onPress={() => onSelect(i)}
            style={[styles.row, active && styles.rowActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <View style={[styles.swatch, { backgroundColor: routeColor(r) }]} />
            <View style={styles.flex}>
              <Text style={styles.rowLabel}>{r.label}</Text>
              <Text style={styles.rowSub}>
                {formatDistance(r.lengthMeters)} · {Math.round(r.mainStreetShare * 100)} % grandes rues
                {night ? ` · ${Math.round(r.litShare * 100)} % éclairé` : ""}
              </Text>
            </View>
            <Text style={styles.time}>{r.durationMinutes} min</Text>
          </Pressable>
        );
      })}
      {route.worst && (
        <Text style={styles.warning}>
          Passage le plus exposé : {route.worst.name ?? "une petite voie"} ({route.worst.lengthMeters} m
          {route.worst.reasons.length ? `, ${route.worst.reasons.join(", ")}` : ""}), en pointillés orange.
        </Text>
      )}
      <Pressable style={styles.start} onPress={onStart} accessibilityRole="button">
        <Ionicons name="navigate" size={18} color={colors.onPrimary} />
        <Text style={styles.startText}>Démarrer</Text>
      </Pressable>
      <Text style={styles.attribution}>Rues {attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.text, fontSize: 20, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: radius.button },
  rowActive: { backgroundColor: colors.primarySoft },
  swatch: { width: 5, alignSelf: "stretch", borderRadius: 3 },
  flex: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: 16, fontWeight: "600" },
  rowSub: { color: colors.muted, fontSize: 13 },
  time: { color: colors.text, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  warning: { color: colors.warning, fontSize: 13 },
  start: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 12,
    ...outline,
  },
  startText: { color: colors.onPrimary, fontSize: 17, fontWeight: "600" },
  attribution: { color: colors.muted, fontSize: 10, textAlign: "right" },
});
