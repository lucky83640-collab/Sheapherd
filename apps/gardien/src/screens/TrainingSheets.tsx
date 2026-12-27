import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { publicApi, type GuardianApi, type Profile, type Training } from "../api";
import { Button, Group, Title, page, text } from "../components/ui";
import { colors, radius } from "../theme";

function useTraining() {
  const [training, setTraining] = useState<Training | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    publicApi.training().then(setTraining, (e: Error) => setError(e.message));
  }, []);
  return { training, error, setError };
}

interface Props {
  api: GuardianApi;
  onClose: () => void;
  /** Absent : simple relecture, sans questions ni signature. */
  onDone?: (p: Profile) => void;
}

export function TrainingSheet({ api, onClose, onDone }: Props) {
  const { training, error, setError } = useTraining();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone!(await api.train(answers));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <ScrollView style={page.root} contentContainerStyle={[page.content, styles.bottom]}>
      <Title onBack={onClose}>Formation</Title>
      {training?.lessons.map((l, i) => (
        <Group padded key={l.title}>
          <Text style={styles.lesson}>
            {i + 1}. {l.title}
          </Text>
          <Text style={text.body}>{l.text}</Text>
        </Group>
      ))}
      {onDone && training && <Text style={styles.section}>Trois questions pour vérifier</Text>}
      {onDone &&
        training?.questions.map((q) => (
          <Group padded key={q.id}>
            <Text style={text.label}>{q.question}</Text>
            {q.choices.map((c, i) => {
              const selected = answers[q.id] === i;
              return (
                <Pressable
                  key={c}
                  onPress={() => setAnswers((a) => ({ ...a, [q.id]: i }))}
                  style={[styles.choice, selected && styles.selected]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={21} color={selected ? colors.primary : "#C4C4C7"} />
                  <Text style={[text.body, styles.flex]}>{c}</Text>
                </Pressable>
              );
            })}
          </Group>
        ))}
      {error && <Text style={text.error}>{error}</Text>}
      {onDone && training && (
        <Button title="Valider" onPress={submit} busy={busy} disabled={Object.keys(answers).length < training.questions.length} />
      )}
    </ScrollView>
  );
}

export function CharterSheet({ api, onClose, onDone }: Props) {
  const { training, error, setError } = useTraining();
  const [busy, setBusy] = useState(false);

  const sign = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone!(await api.signCharter(training!.charterVersion));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <ScrollView style={page.root} contentContainerStyle={[page.content, styles.bottom]}>
      <Title onBack={onClose}>Charte</Title>
      {training && (
        <Group padded>
          {training.charter.map((c) => (
            <View key={c} style={styles.line}>
              <Ionicons name="checkmark" size={20} color={colors.success} />
              <Text style={[text.body, styles.flex]}>{c}</Text>
            </View>
          ))}
        </Group>
      )}
      {error && <Text style={text.error}>{error}</Text>}
      {onDone && training && <Button title="Je m'engage à respecter la charte" onPress={sign} busy={busy} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bottom: { paddingBottom: 40 },
  lesson: { fontSize: 18, fontWeight: "700", color: colors.text },
  section: { fontSize: 20, fontWeight: "700", color: colors.text, marginTop: 6 },
  choice: { flexDirection: "row", alignItems: "center", gap: 10, padding: 11, borderRadius: radius.button, backgroundColor: colors.surfaceMuted },
  selected: { backgroundColor: colors.primarySoft },
  line: { flexDirection: "row", gap: 10 },
});
