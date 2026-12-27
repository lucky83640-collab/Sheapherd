import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import type { GuardianApi, Hours, Profile } from "../api";
import type { ClosedAppAlerts, useClosedAppAlerts } from "../notifications";
import { Button, Group, Row, Title, page, text } from "../components/ui";
import { formatRadius } from "../geo";
import { colors } from "../theme";
import { CharterSheet, TrainingSheet } from "./TrainingSheets";

const HOURS: { value: Hours; label: string }[] = [
  { value: { start: 0, end: 0 }, label: "Toute la journée" },
  { value: { start: 8, end: 20 }, label: "8 h à 20 h" },
  { value: { start: 18, end: 0 }, label: "18 h à minuit" },
  { value: { start: 20, end: 6 }, label: "20 h à 6 h" },
];

const CLOSED_APP: Record<ClosedAppAlerts, string> = {
  inconnu: "Vérification…",
  actif: "Activé",
  a_activer: "À activer",
  refuse: "Autorisations manquantes",
  indisponible: "Pas disponible ici : garde l'app ouverte",
};

export function SettingsSheet({
  api,
  profile,
  closedApp,
  onChange,
  onRewards,
  onSignedOut,
  onClose,
}: {
  api: GuardianApi;
  profile: Profile;
  closedApp: ReturnType<typeof useClosedAppAlerts>;
  onChange: (p: Profile) => void;
  onRewards: () => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<"formation" | "charte" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const update = (change: Parameters<GuardianApi["availability"]>[0]) => {
    setError(null);
    api.availability(change).then(onChange, (e: Error) => setError(e.message));
  };
  const leave = () =>
    Alert.alert("Ne plus être Gardien ?", "Ton compte est supprimé et tes demandes de récompense ne seront plus suivies.", [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer mon compte", style: "destructive", onPress: () => void api.remove().then(onSignedOut, (e: Error) => setError(e.message)) },
    ]);

  if (view === "formation") return <TrainingSheet api={api} onClose={() => setView(null)} />;
  if (view === "charte") return <CharterSheet api={api} onClose={() => setView(null)} />;
  return (
    <ScrollView style={page.root} contentContainerStyle={[page.content, styles.bottom]}>
      <Title onBack={onClose}>Réglages</Title>
      <View style={styles.me}>
        <View style={styles.avatar}>
          <Text style={styles.initial}>{profile.firstName[0].toUpperCase()}</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.name}>{profile.firstName}</Text>
          <Text style={text.small}>Gardien vérifié{profile.demo ? " (démonstration)" : ""}</Text>
        </View>
        <Ionicons name="shield-checkmark" size={26} color={colors.primary} />
      </View>
      {error && <Text style={text.error}>{error}</Text>}
      <Group>
        <Row
          icon="notifications"
          color={colors.danger}
          title="Recevoir les alertes"
          right={
            <Switch
              value={profile.available}
              onValueChange={(available) => update({ available })}
              trackColor={{ true: colors.success }}
              accessibilityLabel="Recevoir les alertes"
            />
          }
        />
        <Row
          icon="phone-portrait"
          color={colors.primary}
          title="Être prévenu app fermée"
          sub={CLOSED_APP[closedApp.status]}
          onPress={closedApp.status === "a_activer" || closedApp.status === "refuse" ? closedApp.propose : undefined}
        />
        <Choice
          icon="walk"
          color={colors.success}
          title="Distance maximale"
          options={profile.radiusChoices.map((value) => ({ value, label: formatRadius(value) }))}
          selected={(v) => v === profile.radiusMeters}
          onSelect={(radiusMeters) => update({ radiusMeters })}
        />
        <Choice
          icon="time"
          color={colors.purple}
          title="Horaires"
          options={HOURS}
          selected={(v) => v.start === profile.hours.start && v.end === profile.hours.end}
          onSelect={(hours) => update({ hours })}
        />
      </Group>
      <Group>
        <Row icon="gift" color={colors.warning} title="Mes récompenses" onPress={onRewards} />
        <Row icon="document-text" color={colors.gray} title="Charte du Gardien" sub="Signée" onPress={() => setView("charte")} />
        <Row icon="school" color={colors.primary} title="Revoir la formation" onPress={() => setView("formation")} />
      </Group>
      <Text style={text.small}>
        Une alerte part d'abord des Gardiens les plus proches, puis s'étend jusqu'à la distance que tu as choisie.
      </Text>
      <Text style={text.small}>
        Ta position précise est envoyée seulement quand tu es disponible ou en train d'aider, même app fermée si tu l'as autorisé. Le serveur garde
        la dernière, 30 minutes au plus, et l'efface dès que tu te mets en pause. Personne ne la voit, ni les autres Gardiens, ni la personne aidée, qui
        connaît seulement ton prénom et ton temps d'arrivée. Pour
        économiser la batterie, mets-toi en pause quand tu ne peux pas aider.
      </Text>
      <Button title="Ne plus être Gardien" kind="plainDanger" onPress={leave} />
    </ScrollView>
  );
}

function Choice<T>({
  icon,
  color,
  title,
  options,
  selected,
  onSelect,
}: {
  icon: "walk" | "time";
  color: string;
  title: string;
  options: { value: T; label: string }[];
  selected: (v: T) => boolean;
  onSelect: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => selected(o.value));
  return (
    <View>
      <Row
        icon={icon}
        color={color}
        title={title}
        sub={current?.label}
        right={<Ionicons name={open ? "chevron-up" : "chevron-down"} size={17} color="#C4C4C7" />}
        onPress={() => setOpen((o) => !o)}
      />
      {open &&
        options.map((o) => (
          <Pressable
            key={o.label}
            style={styles.option}
            onPress={() => {
              onSelect(o.value);
              setOpen(false);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: selected(o.value) }}
          >
            <Text style={[text.body, styles.flex]}>{o.label}</Text>
            {selected(o.value) && <Ionicons name="checkmark" size={20} color={colors.primary} />}
          </Pressable>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bottom: { paddingBottom: 40 },
  me: { flexDirection: "row", alignItems: "center", gap: 13, backgroundColor: colors.surface, borderRadius: 16, padding: 14 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: "#D1D1D6", alignItems: "center", justifyContent: "center" },
  initial: { fontSize: 21, fontWeight: "600", color: "#FFFFFF" },
  name: { fontSize: 17, fontWeight: "600", color: colors.text },
  option: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingLeft: 60, paddingRight: 15 },
});
