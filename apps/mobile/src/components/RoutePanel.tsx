import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { PlannedRoute } from "../api";
import { colors, radius } from "../theme";

export const ROUTE_COLORS: Record<PlannedRoute["profile"], string> = {
  rapide: "#8E8E93",
  equilibre: "#007AFF",
  recommande: "#34C759",
};

export const formatDistance = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;

/** On dit « inconnu » quand l'éclairage de la plus grande partie du trajet n'est pas renseigné. */
const lightingLabel = (r: PlannedRoute) =>
  r.litUnknownShare > 0.5
    ? "éclairage inconnu"
    : `${Math.round(r.litShare * 100)} % éclairé${r.litUnknownShare >= 0.1 ? `, ${Math.round(r.litUnknownShare * 100)} % inconnu` : ""}`;

const count = (n: number, one: string, many: string) => (n === 0 ? `aucun ${one} connu` : `${n} ${n > 1 ? many : one}`);
/** « 84 lampadaires · 12 caméras » : ce que l'on connaît le long du trajet, pas forcément tout ce qui existe. */
const landmarksLabel = (r: PlannedRoute) =>
  [
    r.lampPositions && count(r.lampPositions.length, "lampadaire", "lampadaires"),
    r.cameras > 0 ? `${r.cameras} caméra${r.cameras > 1 ? "s" : ""}` : "aucune caméra connue",
  ]
    .filter(Boolean)
    .join(" · ");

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
          <Ionicons name="close-circle" size={26} color="rgba(60,60,67,0.35)" />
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
            <View style={[styles.swatch, { backgroundColor: ROUTE_COLORS[r.profile] }]} />
            <View style={styles.flex}>
              <Text style={styles.rowLabel}>{r.label}</Text>
              <Text style={styles.rowSub}>
                {formatDistance(r.lengthMeters)} · {Math.round(r.mainStreetShare * 100)} % grandes rues
                {night ? ` · ${lightingLabel(r)}` : ""}
              </Text>
              <Text style={styles.rowSub}>{landmarksLabel(r)}</Text>
            </View>
            <Text style={styles.time}>{r.durationMinutes} min</Text>
          </Pressable>
        );
      })}
      {!night && <Text style={styles.note}>En plein jour, les lampadaires ne comptent pas dans le choix du trajet.</Text>}
      {route.fastRoadMeters >= 20 && (
        <Text style={styles.warning}>
          {formatDistance(route.fastRoadMeters)} sur une route rapide sans trottoir : marche face aux voitures, bien visible.
        </Text>
      )}
      {route.worst && (
        <Text style={styles.warning}>
          Passage le plus exposé : {route.worst.name ?? "une petite voie"} ({route.worst.lengthMeters} m
          {route.worst.reasons.length ? `, ${route.worst.reasons.join(", ")}` : ""}), en pointillés orange.
        </Text>
      )}
      <Pressable style={styles.start} onPress={onStart} accessibilityRole="button">
        <Ionicons name="navigate" size={18} color="#FFFFFF" />
        <Text style={styles.startText}>Démarrer</Text>
      </Pressable>
      <Text style={styles.attribution}>Rues {attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.text, fontSize: 20, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: radius.button },
  rowActive: { backgroundColor: colors.primarySoft },
  swatch: { width: 5, alignSelf: "stretch", borderRadius: 3 },
  flex: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: 16, fontWeight: "600" },
  rowSub: { color: colors.muted, fontSize: 13 },
  time: { color: colors.text, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  note: { color: colors.muted, fontSize: 13 },
  warning: { color: "#B45309", fontSize: 13 },
  start: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 13,
  },
  startText: { color: "#FFFFFF", fontSize: 17, fontWeight: "600" },
  attribution: { color: colors.muted, fontSize: 10, textAlign: "right" },
});
