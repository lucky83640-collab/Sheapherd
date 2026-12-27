import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { AssignedAlert, GuardianApi } from "../api";
import { Button, Done, Group, Row, Title, openEmergency, page, text } from "../components/ui";
import { colors } from "../theme";
import { recordProof } from "../video";
import { WitnessForm } from "./WitnessForm";

/** Sur place : le 17 d'abord, puis les gestes, puis les preuves. */
export function OnSiteScreen({
  api,
  alert,
  error,
  onFinish,
  onLeave,
  onMessages,
}: {
  api: GuardianApi;
  alert: AssignedAlert;
  error: string | null;
  onFinish: () => Promise<boolean>;
  onLeave: () => void;
  onMessages: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [filming, setFilming] = useState(false);
  const [addingWitness, setAddingWitness] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const count = (type: string) => alert.deposits.filter((d) => d.type === type).length;
  const videos = count("video_horodatee");
  const witnesses = count("temoin_independant");

  const film = async () => {
    setFilming(true);
    setProblem(null);
    try {
      const sha256 = await recordProof();
      if (sha256) await api.depositVideo(alert.id, sha256);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setFilming(false);
    }
  };

  const finish = async () => {
    setBusy(true);
    if (!(await onFinish())) setBusy(false);
  };

  return (
    <ScrollView
      style={page.root}
      contentContainerStyle={[page.content, { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 18 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.head}>
        <Title>Tu es sur place</Title>
        <Text style={text.sub}>
          Dis « {alert.codeWord} » à {alert.firstName} pour te faire reconnaître.
        </Text>
      </View>
      <View style={styles.calls}>
        <Button title="Appeler le 17" icon="call" kind="danger" onPress={() => openEmergency("17", setProblem)} style={styles.police} />
        <Button title="Tu ne peux pas parler ? SMS au 114" kind="plain" onPress={() => openEmergency("114", setProblem)} />
      </View>
      {(problem ?? error) && <Text style={text.error}>{problem ?? error}</Text>}
      <Group>
        <Row icon="people" color={colors.success} title={`Reste avec ${alert.firstName}`} sub="Dans un lieu éclairé et fréquenté" />
        <Row icon="eye" color={colors.primary} title="Garde tes distances" sub="Ne poursuis personne" />
        <Row icon="hand-left" color={colors.warning} title="Danger pour toi ?" sub="Éloigne-toi et appelle le 17" onPress={onLeave} />
      </Group>
      <Group>
        <Row
          icon="videocam"
          color={colors.purple}
          title={filming ? "Enregistrement de la preuve…" : "Filmer une preuve"}
          sub={videos ? `${videos} vidéo${videos > 1 ? "s" : ""}, gardée${videos > 1 ? "s" : ""} sur ton téléphone` : "1 min au plus, gardée sur ton téléphone"}
          right={videos ? <Done /> : undefined}
          onPress={filming ? undefined : film}
        />
        <Row
          icon="person-add"
          color={colors.gray}
          title="Ajouter un témoin"
          sub={witnesses ? `${witnesses} témoin${witnesses > 1 ? "s" : ""}` : "Quelqu'un d'autre a vu la scène"}
          right={witnesses ? <Done /> : undefined}
          onPress={() => setAddingWitness((v) => !v)}
        />
        <Row icon="chatbubble" color={colors.primary} title="Messages" onPress={onMessages} />
      </Group>
      {addingWitness && (
        <WitnessForm
          onSubmit={async (w) => {
            await api.depositWitness(alert.id, w);
            setAddingWitness(false);
          }}
        />
      )}
      <View style={styles.flex} />
      <Button title={`${alert.firstName} est en sécurité, terminer`} kind="plain" onPress={() => void finish()} busy={busy} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: 6 },
  calls: { gap: 10 },
  police: { minHeight: 72, borderRadius: 18 },
});
