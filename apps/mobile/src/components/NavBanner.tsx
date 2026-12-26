import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { StepType } from "../api";
import { formatStepDistance, type nextStep } from "../navigation/guidance";
import type { GuidanceStatus } from "../navigation/useGuidance";
import { WALK_M_PER_MIN, colors, radius } from "../theme";
import { Glass } from "./Glass";
import { formatDistance } from "./RoutePanel";

/** Rotation de la flèche (0 = tout droit). */
const ARROW_ANGLE: Partial<Record<StepType, number>> = {
  legerement_droite: 45,
  droite: 90,
  franchement_droite: 135,
  demi_tour: 180,
  franchement_gauche: -135,
  gauche: -90,
  legerement_gauche: -45,
};

const OFF_ROUTE_TEXT: Record<Exclude<GuidanceStatus, "on_route">, { title: string; text: string }> = {
  rerouting: { title: "Nouveau trajet…", text: "Tu as quitté le trajet, je le recalcule." },
  offline: {
    title: "Serveur injoignable",
    text: "Tu as quitté le trajet. Je le garde affiché pour que tu puisses le rejoindre, et je réessaie.",
  },
  no_route: { title: "Hors du trajet", text: "Pas de nouveau trajet depuis ici. Rejoins la ligne sur la carte." },
};

/** Bandeau de navigation : prochaine indication, distance et temps restants, bouton Arrêter. */
export function NavBanner({
  status,
  serverDown,
  next,
  remaining,
  onStop,
}: {
  status: GuidanceStatus;
  /** Serveur injoignable alors qu'on est bien sur le trajet. */
  serverDown: boolean;
  next: ReturnType<typeof nextStep>;
  /** Distance restante en mètres, ou null tant que la position est inconnue. */
  remaining: number | null;
  onStop: () => void;
}) {
  const off = status === "on_route" ? null : OFF_ROUTE_TEXT[status];
  const title = off ? off.title : next ? (next.step.type === "depart" ? "Départ" : formatStepDistance(next.inMeters)) : "Suis la ligne";
  const text = off ? off.text : next?.step.instruction;
  return (
    <Glass rounded={22}>
      <View style={styles.root}>
        <View style={styles.step} accessible accessibilityLiveRegion="polite">
          <View style={[styles.icon, off && styles.iconOff]}>
            {status === "rerouting" ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : off ? (
              <Ionicons name={status === "offline" ? "cloud-offline" : "alert"} size={26} color="#FFFFFF" />
            ) : next?.step.type === "arrivee" ? (
              <Ionicons name="flag" size={26} color="#FFFFFF" />
            ) : (
              <Ionicons
                name="arrow-up"
                size={30}
                color="#FFFFFF"
                style={{ transform: [{ rotate: `${(next && ARROW_ANGLE[next.step.type]) ?? 0}deg` }] }}
              />
            )}
          </View>
          <View style={styles.flex}>
            <Text style={styles.title}>{title}</Text>
            {text ? <Text style={styles.text}>{text}</Text> : null}
          </View>
        </View>
        {serverDown && !off && (
          <Text style={styles.notice}>Serveur injoignable : ton trajet reste affiché, tu peux continuer.</Text>
        )}
        <View style={styles.footer}>
          <Text style={styles.remaining}>
            {remaining === null
              ? "En attente de ta position"
              : `${formatDistance(remaining)} · ${Math.max(1, Math.round(remaining / WALK_M_PER_MIN))} min restantes`}
          </Text>
          <Pressable style={styles.stop} onPress={onStop} accessibilityRole="button">
            <Text style={styles.stopText}>Arrêter</Text>
          </Pressable>
        </View>
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  root: { padding: 14, gap: 12 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: {
    width: 52,
    height: 52,
    borderRadius: radius.control,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  iconOff: { backgroundColor: "#FF9500" }, // iOS systemOrange
  flex: { flex: 1 },
  title: { fontSize: 26, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  text: { fontSize: 17, color: colors.text },
  notice: { fontSize: 14, color: "#B45309" },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  remaining: { flex: 1, fontSize: 16, color: colors.text, fontVariant: ["tabular-nums"] },
  stop: { backgroundColor: colors.danger, borderRadius: radius.button, paddingHorizontal: 16, paddingVertical: 9 },
  stopText: { color: "#FFFFFF", fontSize: 17, fontWeight: "600" },
});
