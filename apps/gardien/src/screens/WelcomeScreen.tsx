import { useEffect, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { publicApi } from "../api";
import { BirthDateField, toIsoDate } from "../components/BirthDateField";
import { Button, Group, Note, page, text } from "../components/ui";
import { colors } from "../theme";

export function WelcomeScreen({ onRegistered }: { onRegistered: (token: string) => Promise<void> }) {
  const insets = useSafeAreaInsets();
  const [firstName, setFirstName] = useState("");
  const [birth, setBirth] = useState("");
  const [minAge, setMinAge] = useState<number | null>(null);
  const birthDate = toIsoDate(birth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    publicApi.minAge().then(setMinAge, () => undefined);
  }, []);

  const register = async () => {
    if (!birthDate) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await publicApi.register(firstName.trim(), birthDate);
      await onRegistered(token);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={page.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[page.content, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 18 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Image source={require("../../assets/logo-tile.png")} style={styles.logo} />
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">
            Devenir Gardien
          </Text>
          <Text style={[text.sub, text.center]}>Aide les personnes en danger près de toi.</Text>
        </View>
        <Group padded>
          <Text style={text.label}>Ton prénom</Text>
          <TextInput
            value={firstName}
            onChangeText={setFirstName}
            style={styles.input}
            maxLength={40}
            autoComplete="given-name"
            textContentType="givenName"
            accessibilityLabel="Ton prénom"
            returnKeyType="done"
          />
          <Text style={text.small}>La personne aidée ne verra que ce prénom.</Text>
        </Group>
        <Group padded>
          <BirthDateField value={birth} onChange={setBirth} minAge={minAge} />
        </Group>
        <Note icon="shield-checkmark" color={colors.primary}>
          Un Gardien alerte le 17, accompagne et témoigne. Il ne poursuit et n'affronte jamais personne.
        </Note>
        {error && <Text style={text.error}>{error}</Text>}
        <View style={styles.flex} />
        <Button title="Commencer" onPress={register} busy={busy} disabled={!firstName.trim() || !birthDate} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  logo: { width: 84, height: 84, alignSelf: "center" },
  head: { gap: 6 },
  title: { fontSize: 32, fontWeight: "700", textAlign: "center", color: colors.text },
  input: { backgroundColor: colors.surfaceMuted, borderRadius: 10, padding: 13, fontSize: 17, color: colors.text },
});
