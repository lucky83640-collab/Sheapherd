import { StyleSheet, Text, TextInput } from "react-native";
import { colors } from "../theme";
import { text } from "./ui";

/** Ajoute les barres pendant la frappe : 05032001 devient 05/03/2001. */
const format = (typed: string) => {
  const d = typed.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
};

/** « 05/03/2001 » devient « 2001-03-05 ». null tant que la date n'est pas complète ; le serveur vérifie le reste. */
export function toIsoDate(typed: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(typed);
  return m && `${m[3]}-${m[2]}-${m[1]}`;
}

export function BirthDateField({ value, onChange, minAge }: { value: string; onChange: (typed: string) => void; minAge: number | null }) {
  return (
    <>
      <Text style={text.label}>Ta date de naissance</Text>
      <TextInput
        value={value}
        onChangeText={(t) => onChange(format(t))}
        style={styles.input}
        placeholder="JJ/MM/AAAA"
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        maxLength={10}
        autoComplete="birthdate-full"
        textContentType="birthdate"
        accessibilityLabel="Ta date de naissance, jour, mois, année"
      />
      <Text style={text.small}>
        {minAge ? `Il faut avoir au moins ${minAge} ans. ` : ""}Ta date sert seulement à vérifier ton âge : elle n'est pas gardée.
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  input: { backgroundColor: colors.surfaceMuted, borderRadius: 10, padding: 13, fontSize: 17, color: colors.text },
});
