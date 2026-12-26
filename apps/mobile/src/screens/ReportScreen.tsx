import * as Location from "expo-location";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../api";
import { colors, outline, radius } from "../theme";

const CATEGORIES = [
  { id: "vol", label: "Vol" },
  { id: "agression", label: "Agression" },
  { id: "harcelement", label: "Harcèlement" },
  { id: "pickpocket", label: "Pickpocket" },
  { id: "eclairage_defaillant", label: "Rue mal éclairée" },
  { id: "autre", label: "Autre" },
];

export function ReportScreen() {
  const [category, setCategory] = useState("vol");
  const [severity, setSeverity] = useState(3);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return setMessage("Autorise la localisation pour signaler un incident.");
      const loc = await Location.getCurrentPositionAsync({});
      await api.report({ position: { lat: loc.coords.latitude, lng: loc.coords.longitude }, category, severity });
      setMessage("Merci, ton signalement a été envoyé. Il sera vérifié avant de compter pleinement.");
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Signaler un incident</Text>
      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Pressable key={c.id} onPress={() => setCategory(c.id)} style={[styles.chip, category === c.id && styles.chipOn]}>
            <Text style={category === c.id ? styles.chipTextOn : styles.chipText}>{c.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>Gravité : {severity}/5</Text>
      <View style={styles.chips}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setSeverity(n)} style={[styles.chip, severity === n && styles.chipOn]}>
            <Text style={severity === n ? styles.chipTextOn : styles.chipText}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={styles.button} onPress={submit} accessibilityRole="button">
        <Text style={styles.buttonText}>Envoyer</Text>
      </Pressable>
      {message && <Text style={styles.message}>{message}</Text>}
      <Text style={styles.note}>En cas de danger immédiat, appelle le 17 (police) ou le 112.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "800", color: colors.text },
  label: { color: colors.text, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { ...outline, backgroundColor: colors.surface, borderRadius: 20, paddingVertical: 8, paddingHorizontal: 14 },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text },
  chipTextOn: { color: colors.onPrimary, fontWeight: "600" },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: 14, alignItems: "center", ...outline },
  buttonText: { color: colors.onPrimary, fontWeight: "700", fontSize: 17 },
  message: { color: colors.text },
  note: { color: colors.muted, marginTop: "auto" },
});
