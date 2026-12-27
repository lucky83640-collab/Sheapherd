import * as Location from "expo-location";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { APP_NAME } from "../appName";
import { ZoneWidget } from "../../modules/zone-widget";
import { colors, radius } from "../theme";

/** Page « Widget » des réglages : explique le widget « Ma zone » et recueille l'accord pour le suivi quand l'app est fermée. */
export function WidgetSettings() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  /** L'utilisateur veut la mise à jour, mais iOS n'accorde pas « Toujours ». */
  const [needsSettings, setNeedsSettings] = useState(false);

  const refresh = useCallback(async () => {
    if (!ZoneWidget) return;
    const [on, perm] = await Promise.all([ZoneWidget.isEnabled(), Location.getBackgroundPermissionsAsync()]);
    setEnabled(on && perm.granted);
    if (perm.granted) setNeedsSettings(false);
  }, []);

  // Relit l'état à l'ouverture et au retour des réglages.
  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener("change", (s) => s === "active" && void refresh());
    return () => sub.remove();
  }, [refresh]);

  const toggle = async (on: boolean) => {
    if (!ZoneWidget || busy) return;
    setBusy(true);
    try {
      if (!on) {
        await ZoneWidget.disable();
        setNeedsSettings(false);
      } else {
        const fg = await Location.requestForegroundPermissionsAsync();
        const bg = fg.granted ? await Location.requestBackgroundPermissionsAsync() : fg;
        if (bg.granted) await ZoneWidget.enable();
        setNeedsSettings(!bg.granted);
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  return (
    <View style={styles.content}>
      <Text style={styles.text}>
        Il affiche ton quartier et son niveau de vigilance. Il marche sans Internet, à Marseille pour l'instant.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>L'ajouter</Text>
        <Text style={styles.text}>
          Écran d'accueil : appui long sur un espace vide, « Modifier », « Ajouter un widget », puis {APP_NAME}.
        </Text>
        <Text style={styles.text}>
          Écran verrouillé : appui long sur l'écran, « Personnaliser », puis touche la zone des widgets.
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.cardTitle, styles.flex]}>Mettre à jour quand l'app est fermée</Text>
          <Switch
            value={enabled}
            onValueChange={(v) => void toggle(v)}
            disabled={busy}
            accessibilityLabel="Mettre à jour quand l'app est fermée"
          />
        </View>
        <Text style={styles.text}>
          iOS te demandera l'autorisation « Toujours ». {APP_NAME} relève alors ta position quand tu te déplaces, même
          fermée.
        </Text>
        <Text style={styles.text}>
          • Seule la dernière position est gardée, sur ton téléphone. Elle n'est pas envoyée.{"\n"}• Pas de GPS en
          continu, pour ménager la batterie.{"\n"}• Si tu désactives, la position gardée est effacée.
        </Text>
        <Text style={styles.text}>
          Sans cette option, le widget s'actualise surtout quand tu le regardes ou que tu ouvres l'app.
        </Text>
        {needsSettings && (
          <Pressable style={styles.button} onPress={() => void Linking.openSettings()} accessibilityRole="button">
            <Text style={styles.buttonText}>Choisir « Toujours » dans les réglages</Text>
          </Pressable>
        )}
      </View>

      <Text style={styles.note}>
        Le widget affiche l'heure de ta position. Après 30 minutes sans nouvelle position, il n'affiche plus le niveau
        de la zone. Il ne tient pas compte des signalements récents : ouvre la carte pour les voir. Il peut être
        visible sur ton écran verrouillé.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 10 },
  cardTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  flex: { flex: 1 },
  text: { fontSize: 15, lineHeight: 21, color: colors.text },
  note: { fontSize: 13, lineHeight: 18, color: colors.muted },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: 13, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "600", fontSize: 16 },
});
