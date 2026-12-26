import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import type { GuardianApi, Help } from "../api";
import { Group, Note, Title, page, text } from "../components/ui";
import { colors } from "../theme";

const date = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/** Suivi des demandes. Aucun versement n'est développé : voir docs/LEGAL-SECURITE.md. */
export function RewardsSheet({ api, onClose }: { api: GuardianApi; onClose: () => void }) {
  const [helps, setHelps] = useState<Help[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.helps().then(setHelps, (e: Error) => setError(e.message));
  }, [api]);

  return (
    <ScrollView style={page.root} contentContainerStyle={[page.content, styles.bottom]}>
      <Title onBack={onClose}>Récompenses</Title>
      <Note icon="lock-closed" color={colors.warning}>
        Pas encore de versement : les récompenses attendent la validation d'un avocat.
      </Note>
      {!helps && !error && <ActivityIndicator />}
      {error && <Text style={text.error}>{error}</Text>}
      {helps?.length === 0 && <Text style={[text.sub, text.center]}>Tu n'as pas encore aidé quelqu'un.</Text>}
      {helps?.map((h) => (
        <Claim key={h.alertId} help={h} />
      ))}
      <Group padded>
        <Text style={text.label}>Comment le montant est calculé</Text>
        <Line icon="people" label="Plus il y a d'abonnés, plus il monte" />
        <Line icon="trending-up" label="Il augmente avec tes récompenses passées" />
      </Group>
    </ScrollView>
  );
}

function Claim({ help }: { help: Help }) {
  const { claim } = help;
  const steps = [
    { done: claim.victimConfirmed === true, title: `Aide confirmée${help.firstName ? ` par ${help.firstName}` : ""}`, sub: "La personne dit que tu l'as aidée" },
    { done: claim.complaintFiled, title: "Plainte déposée", sub: "Obligatoire après une alerte" },
    { done: claim.offenderFound, title: "Fautif retrouvé", sub: "L'enquête peut être longue" },
    { done: claim.proofsVerified, title: "Preuves vérifiées", sub: "Présence, et vidéo avec témoin ou attestation officielle" },
    {
      done: claim.proofsVerified,
      title: "Récompense accordée",
      sub: claim.amountCents ? `${(claim.amountCents / 100).toLocaleString("fr-FR")} €, en attente de versement` : "Montant calculé à la fin",
    },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <View style={styles.claim}>
      <Text style={text.sub}>Aide du {date(help.date)}</Text>
      <Group padded>
        {claim.status === "refusee" ? (
          <Text style={text.body}>Demande refusée. {claim.reason}</Text>
        ) : (
          steps.map((s, i) => (
            <View key={s.title} style={styles.step} accessible accessibilityLabel={`${s.title} : ${s.done ? "fait" : "en attente"}`}>
              {i < steps.length - 1 && <View style={styles.line} />}
              <View style={[styles.dot, s.done && styles.dotDone, i === next && styles.dotNext]}>
                {s.done && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
              </View>
              <View style={styles.flex}>
                <Text style={[styles.stepTitle, !s.done && i !== next && styles.later]}>{s.title}</Text>
                <Text style={text.small}>{s.sub}</Text>
              </View>
            </View>
          ))
        )}
      </Group>
    </View>
  );
}

function Line({ icon, label }: { icon: "people" | "trending-up"; label: string }) {
  return (
    <View style={styles.reason}>
      <Ionicons name={icon} size={19} color={colors.primary} />
      <Text style={[text.body, styles.flex]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bottom: { paddingBottom: 40 },
  claim: { gap: 8 },
  step: { flexDirection: "row", gap: 13, paddingBottom: 8 },
  line: { position: "absolute", left: 11.5, top: 24, bottom: -10, width: 2, backgroundColor: "#E3E3E6" },
  dot: { width: 25, height: 25, borderRadius: 13, borderWidth: 2.5, borderColor: "#D1D1D6", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  dotDone: { backgroundColor: colors.success, borderColor: colors.success },
  dotNext: { borderColor: colors.primary, borderWidth: 7 },
  stepTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  later: { color: colors.muted },
  reason: { flexDirection: "row", alignItems: "center", gap: 10 },
});
