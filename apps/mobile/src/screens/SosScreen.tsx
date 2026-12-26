import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../api";
import { colors, outline, radius } from "../theme";

export function SosScreen() {
  const [status, setStatus] = useState<string | null>(null);

  const triggerSos = async () => {
    try {
      // TODO : identifiant réel après l'authentification.
      const alert = await api.sos("demo-user");
      setStatus(`Alerte envoyée aux Gardiens proches (n° ${alert.id.slice(0, 8)}).`);
    } catch (e) {
      setStatus(`Impossible d'envoyer l'alerte : ${(e as Error).message}. Appelle le 17.`);
    }
  };

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Besoin d'aide ?</Text>
      <Pressable style={styles.sos} onLongPress={triggerSos} delayLongPress={800} accessibilityRole="button">
        <Text style={styles.sosText}>SOS</Text>
        <Text style={styles.hint}>Appui long pour alerter</Text>
      </Pressable>
      {status && <Text style={styles.status}>{status}</Text>}
      <Pressable style={styles.call} onPress={() => Linking.openURL("tel:17")} accessibilityRole="button">
        <Text style={styles.callText}>Appeler le 17 (police)</Text>
      </Pressable>
      <Pressable style={styles.call} onPress={() => Linking.openURL("sms:114")} accessibilityRole="button">
        <Text style={styles.callText}>SMS au 114 (urgence par écrit)</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 20, alignItems: "center", gap: 18 },
  title: { fontSize: 28, fontWeight: "800", color: colors.text, alignSelf: "flex-start" },
  sos: {
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: colors.danger,
    ...outline,
    borderWidth: 6,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 20,
  },
  sosText: { color: "#FFFFFF", fontSize: 48, fontWeight: "800" },
  hint: { color: "#FFFFFF" },
  status: { color: colors.text, textAlign: "center" },
  call: { ...outline, backgroundColor: colors.steel, borderRadius: radius.button, padding: 14, alignSelf: "stretch", alignItems: "center" },
  callText: { color: colors.text, fontWeight: "600" },
});
