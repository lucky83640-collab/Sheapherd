import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { api, type Plan } from "../api";
import { colors, outline, radius } from "../theme";

const price = (cents: number) => (cents === 0 ? "Gratuit" : `${(cents / 100).toFixed(2).replace(".", ",")} € / mois`);

export function PlansScreen() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.plans().then(setPlans).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.root}>
      <Text style={styles.title}>Abonnements</Text>
      {error && <Text style={{ color: colors.danger }}>{error}</Text>}
      {plans.map((p) => (
        <View key={p.id} style={styles.card}>
          <Text style={styles.name}>{p.name}</Text>
          <Text style={styles.price}>{price(p.priceCentsPerMonth)}</Text>
          {p.features.map((f) => (
            <Text key={f} style={styles.feature}>• {f}</Text>
          ))}
        </View>
      ))}
      <Text style={styles.note}>
        Les Gardiens ne sont récompensés que si une plainte a été déposée et que l'auteur a été retrouvé.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { padding: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "800", color: colors.text },
  card: { ...outline, backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 4 },
  name: { fontSize: 18, fontWeight: "800", color: colors.text },
  price: { color: colors.primary, fontWeight: "700", fontSize: 16, marginBottom: 6 },
  feature: { color: colors.text },
  note: { color: colors.muted },
});
