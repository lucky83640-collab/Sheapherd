import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { AssignedAlert } from "../api";
import { Button, Title, page, text } from "../components/ui";
import { colors } from "../theme";

const QUICK = ["J'arrive.", "Je suis presque là.", "La police est prévenue.", "Va vers un lieu éclairé si tu peux."];

export function ChatSheet({
  alert,
  onSend,
  error,
  onClose,
}: {
  alert: AssignedAlert;
  onSend: (text: string) => Promise<boolean>;
  error: string | null;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (t: string) => {
    setBusy(true);
    if ((await onSend(t)) && t === draft.trim()) setDraft("");
    setBusy(false);
  };
  return (
    <KeyboardAvoidingView style={page.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.head}>
        <Title onBack={onClose}>{alert.firstName}</Title>
        <Text style={text.small}>Les messages sont effacés à la fin de l'aide.</Text>
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {alert.messages.map((m, i) => (
          <View key={i} style={[styles.bubble, m.from === "gardien" ? styles.mine : styles.theirs]}>
            <Text style={[text.body, m.from === "gardien" && styles.white]}>{m.text}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.foot}>
        {error && <Text style={text.error}>{error}</Text>}
        <View style={styles.quick}>
          {QUICK.map((q) => (
            <Pressable key={q} style={styles.chip} onPress={() => void send(q)} disabled={busy} accessibilityRole="button">
              <Text style={styles.chipText}>{q}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput style={page.input} value={draft} onChangeText={setDraft} placeholder="Écrire un message" placeholderTextColor={colors.muted} maxLength={500} accessibilityLabel="Message" />
        <Button title="Envoyer" onPress={() => void send(draft.trim())} disabled={!draft.trim()} busy={busy} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: { padding: 18, paddingBottom: 8, gap: 4 },
  list: { padding: 18, gap: 8, flexGrow: 1, justifyContent: "flex-end" },
  bubble: { maxWidth: "82%", borderRadius: 18, paddingVertical: 9, paddingHorizontal: 14 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.surface },
  white: { color: "#FFFFFF" },
  foot: { padding: 18, paddingBottom: 34, gap: 10 },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: colors.surface, borderRadius: 18, paddingVertical: 9, paddingHorizontal: 13 },
  chipText: { fontSize: 15, color: colors.primary },
});
