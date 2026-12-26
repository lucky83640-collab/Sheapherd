import { useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Button, Group, text } from "../components/ui";
import { colors } from "../theme";

/** Coordonnées d'un témoin, avec son accord. Elles ne sont lues que par la modération. */
export function WitnessForm({ onSubmit }: { onSubmit: (w: { firstName: string; phone: string }) => Promise<void> }) {
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = firstName.trim() && /^\+?[0-9 .]{8,20}$/.test(phone.trim()) && consent;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ firstName: firstName.trim(), phone: phone.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Group padded>
      <TextInput style={styles.input} value={firstName} onChangeText={setFirstName} placeholder="Prénom du témoin" placeholderTextColor={colors.muted} maxLength={40} accessibilityLabel="Prénom du témoin" />
      <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder="Son téléphone" placeholderTextColor={colors.muted} keyboardType="phone-pad" maxLength={20} accessibilityLabel="Téléphone du témoin" />
      <View style={styles.consent}>
        <Text style={[text.small, styles.flex]}>Cette personne accepte d'être contactée pour confirmer ce qu'elle a vu.</Text>
        <Switch value={consent} onValueChange={setConsent} trackColor={{ true: colors.success }} accessibilityLabel="Le témoin est d'accord" />
      </View>
      {error && <Text style={text.error}>{error}</Text>}
      <Button title="Ajouter ce témoin" onPress={() => void submit()} disabled={!valid} busy={busy} />
    </Group>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: { backgroundColor: colors.surfaceMuted, borderRadius: 10, padding: 13, fontSize: 17, color: colors.text },
  consent: { flexDirection: "row", alignItems: "center", gap: 12 },
});
