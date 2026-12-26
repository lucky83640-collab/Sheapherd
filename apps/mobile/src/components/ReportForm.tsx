import * as Location from "expo-location";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../api";
import { colors, radius } from "../theme";

const CATEGORIES = [
  { id: "vol", label: "Vol" },
  { id: "agression", label: "Agression" },
  { id: "harcelement", label: "Harcèlement" },
  { id: "pickpocket", label: "Pickpocket" },
  { id: "eclairage_defaillant", label: "Rue mal éclairée" },
  { id: "autre", label: "Autre" },
];

/** Signalement d'un incident à la position actuelle. Il sert au calcul des zones de vigilance. */
export function ReportForm() {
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
      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Chip key={c.id} label={c.label} on={category === c.id} onPress={() => setCategory(c.id)} />
        ))}
      </View>
      <Text style={styles.label}>Gravité : {severity}/5</Text>
      <View style={styles.chips}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Chip key={n} label={String(n)} on={severity === n} onPress={() => setSeverity(n)} />
        ))}
      </View>
      <Pressable style={styles.button} onPress={submit} accessibilityRole="button">
        <Text style={styles.buttonText}>Envoyer à ma position</Text>
      </Pressable>
      {message && <Text style={styles.message}>{message}</Text>}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
    >
      <Text style={on ? styles.chipTextOn : styles.chipText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  label: { color: colors.text, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: colors.surface, borderRadius: radius.pill, paddingVertical: 10, paddingHorizontal: 14 },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text },
  chipTextOn: { color: "#FFFFFF", fontWeight: "600" },
  button: { backgroundColor: colors.primary, borderRadius: radius.button, padding: 14, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "600", fontSize: 17 },
  message: { color: colors.text },
});
