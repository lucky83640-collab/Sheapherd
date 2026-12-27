import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Action, Help } from "../api";
import { Button, Done, Group, Note, Row, Title, page, text } from "../components/ui";
import { colors, radius } from "../theme";

const ACTIONS: { id: Action; label: string }[] = [
  { id: "appel_17", label: "Appelé le 17" },
  { id: "reste_avec", label: "Resté avec la personne" },
  { id: "raccompagne", label: "Raccompagné la personne" },
  { id: "filme", label: "Filmé" },
];

const MIN_LENGTH = 10;
const time = (d: string) => new Date(d).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ");

export function TestimonyScreen({
  help,
  error,
  onSend,
}: {
  help: Help;
  error: string | null;
  onSend: (actions: Action[], text: string) => Promise<boolean>;
}) {
  const insets = useSafeAreaInsets();
  const videos = help.deposits.filter((d) => d.type === "video_horodatee").length;
  const witnesses = help.deposits.length - videos;
  const [actions, setActions] = useState<Action[]>(videos ? ["filme"] : []);
  const [story, setStory] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    if (!(await onSend(actions, story.trim()))) setBusy(false);
  };

  return (
    <KeyboardAvoidingView style={page.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[page.content, { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.head}>
          <Title>Ton témoignage</Title>
          <Text style={text.sub}>Écris seulement ce que tu as vu ou entendu.</Text>
        </View>
        <Text style={text.label}>Ce que tu as fait</Text>
        <View style={styles.chips}>
          {ACTIONS.map(({ id, label }) => {
            const selected = actions.includes(id);
            return (
              <Pressable
                key={id}
                onPress={() => setActions((a) => (selected ? a.filter((x) => x !== id) : [...a, id]))}
                style={[styles.chip, selected && styles.selected]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
              >
                <Text style={[styles.chipText, selected && styles.white]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={text.label}>Ce que tu as vu</Text>
        <TextInput
          style={[page.input, styles.story]}
          value={story}
          onChangeText={setStory}
          multiline
          maxLength={3000}
          textAlignVertical="top"
          placeholder="L'heure, le lieu, ce qui se passait à ton arrivée…"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Ce que tu as vu"
        />
        <Group>
          {help.onSite && (
            <Row icon="location" color={colors.success} title="Présence sur place" sub={`${time(help.onSite.from)} à ${time(help.onSite.to)}`} right={<Done />} />
          )}
          {videos > 0 && <Row icon="videocam" color={colors.purple} title={`${videos} vidéo${videos > 1 ? "s" : ""}`} sub="Horodatée" right={<Done />} />}
          {witnesses > 0 && <Row icon="person" color={colors.gray} title={`${witnesses} témoin${witnesses > 1 ? "s" : ""}`} right={<Done />} />}
        </Group>
        <Note icon="information-circle" color={colors.primary}>
          N'accuse personne et ne donne aucun nom : c'est le travail de la police.
        </Note>
        {error && <Text style={text.error}>{error}</Text>}
        <View style={styles.flex} />
        <Button title="Envoyer" onPress={() => void send()} busy={busy} disabled={story.trim().length < MIN_LENGTH} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: colors.surface, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 15 },
  selected: { backgroundColor: colors.primary },
  chipText: { fontSize: 16, color: colors.text },
  white: { color: "#FFFFFF" },
  story: { minHeight: 130, borderRadius: radius.card, lineHeight: 23 },
});
