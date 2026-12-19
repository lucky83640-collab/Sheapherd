import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { PlannedRoute } from "../api";
import { colors } from "../theme";

export const ROUTE_COLORS: Record<PlannedRoute["profile"], string> = {
  rapide: "#6B6B76",
  equilibre: "#2F8F83",
  recommande: "#3E4FB8",
};

/** Choix entre les itinéraires et explication du tracé sélectionné. */
export function RoutePanel({
  routes,
  selected,
  onSelect,
  onClose,
  attribution,
}: {
  routes: PlannedRoute[];
  selected: number;
  onSelect: (i: number) => void;
  onClose: () => void;
  attribution: string;
}) {
  const route = routes[selected];
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Itinéraires à pied</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Effacer l'itinéraire" hitSlop={10}>
          <Text style={styles.muted}>✕</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
        {routes.map((r, i) => (
          <Pressable
            key={r.profile}
            onPress={() => onSelect(i)}
            style={[styles.card, i === selected && { borderColor: ROUTE_COLORS[r.profile], borderWidth: 2 }]}
            accessibilityRole="button"
            accessibilityState={{ selected: i === selected }}
          >
            <Text style={[styles.cardLabel, { color: ROUTE_COLORS[r.profile] }]}>{r.label}</Text>
            <Text style={styles.cardTime}>{r.durationMinutes} min</Text>
            <Text style={styles.muted}>
              {formatDistance(r.lengthMeters)} · sécurité {r.safetyScore}/100
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {route.reasons.map((reason) => (
        <Text key={reason} style={styles.reason}>
          • {reason}
        </Text>
      ))}
      {route.worst && (
        <Text style={styles.warning}>
          ⚠ Passage le plus exposé : {route.worst.name ?? "une petite voie"} ({route.worst.lengthMeters} m
          {route.worst.reasons.length ? `, ${route.worst.reasons.join(", ")}` : ""}), en pointillés orange.
        </Text>
      )}
      <Text style={styles.attribution}>Rues {attribution}</Text>
    </View>
  );
}

const formatDistance = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

const styles = StyleSheet.create({
  root: { gap: 6 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  cards: { gap: 8, paddingVertical: 2 },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 120,
  },
  cardLabel: { fontWeight: "700", fontSize: 13 },
  cardTime: { color: colors.text, fontSize: 18, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 12 },
  reason: { color: colors.text, fontSize: 13 },
  warning: { color: "#B45309", fontSize: 13 },
  attribution: { color: colors.muted, fontSize: 10, textAlign: "right" },
});
