import { useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ApiError, type GuardianApi, type Profile } from "../api";
import { BirthDateField, toIsoDate } from "../components/BirthDateField";
import { Button, Done, Group, Note, Row, page, text } from "../components/ui";
import { colors } from "../theme";
import { CharterSheet, TrainingSheet } from "./TrainingSheets";

const IDENTITY = {
  a_faire: "À faire vérifier",
  en_attente: "Vérification en cours",
  verifiee: "Vérifiée",
  refusee: "Refusée",
} as const;

/** Trois étapes avant la première alerte. L'app ne collecte aucune pièce d'identité elle-même. */
export function OnboardingScreen({
  api,
  profile,
  onChange,
  onRefresh,
  onSignedOut,
}: {
  api: GuardianApi;
  profile: Profile;
  onChange: (p: Profile) => void;
  onRefresh: () => void;
  onSignedOut: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<"formation" | "charte" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = { identity: profile.identity === "verifiee", training: profile.trained, charter: profile.charterVersion !== null };

  const askIdentity = () => {
    setError(null);
    api.requestIdentity().then(onChange, (e: Error) => setError(e.message));
  };
  if (profile.age === "a_declarer") return <AgeScreen api={api} profile={profile} onChange={onChange} onSignedOut={onSignedOut} />;

  const finished = (p: Profile) => {
    onChange(p);
    setSheet(null);
  };

  const next = !done.identity && profile.identity === "a_faire"
    ? { title: "Faire vérifier mon identité", run: askIdentity }
    : !done.training
      ? { title: "Commencer la formation", run: () => setSheet("formation") }
      : !done.charter
        ? { title: "Lire et signer la charte", run: () => setSheet("charte") }
        : { title: "Actualiser", run: onRefresh };

  return (
    <>
      <ScrollView
        style={page.root}
        contentContainerStyle={[page.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 18 }]}
      >
        <Image source={require("../../assets/logo-tile.png")} style={styles.logo} />
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">
            Bienvenue {profile.firstName}
          </Text>
          <Text style={[text.sub, text.center]}>Trois étapes avant de recevoir ta première alerte.</Text>
        </View>
        <Group>
          <Row
            icon="id-card"
            color={colors.primary}
            title="Identité"
            sub={IDENTITY[profile.identity]}
            right={done.identity ? <Done /> : undefined}
            onPress={profile.identity === "a_faire" ? askIdentity : undefined}
          />
          <Row
            icon="school"
            color={colors.warning}
            title="Formation"
            sub="Les bons gestes, 5 min"
            right={done.training ? <Done /> : undefined}
            onPress={done.training ? undefined : () => setSheet("formation")}
          />
          <Row
            icon="document-text"
            color={colors.gray}
            title="Charte du Gardien"
            sub={done.charter ? "Signée" : "À lire et à signer"}
            right={done.charter ? <Done /> : undefined}
            onPress={done.charter ? undefined : () => setSheet("charte")}
          />
        </Group>
        {profile.identity === "en_attente" && (
          <Note icon="time" color={colors.warning}>
            Ta demande est enregistrée. Le service qui contrôlera les pièces d'identité n'est pas encore ouvert.
          </Note>
        )}
        {profile.identity === "refusee" && (
          <Note icon="close-circle" color={colors.danger}>
            Ton identité n'a pas pu être vérifiée : tu ne peux pas recevoir d'alertes.
          </Note>
        )}
        {profile.demo && (
          <Note icon="flask" color={colors.purple}>
            Mode démonstration : l'identité est validée d'office et les alertes sont fictives.
          </Note>
        )}
        {error && <Text style={text.error}>{error}</Text>}
        <View style={styles.flex} />
        <Button title={next.title} onPress={next.run} />
      </ScrollView>
      <Modal visible={sheet !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(null)}>
        {sheet === "formation" && <TrainingSheet api={api} onDone={finished} onClose={() => setSheet(null)} />}
        {sheet === "charte" && <CharterSheet api={api} onDone={finished} onClose={() => setSheet(null)} />}
      </Modal>
    </>
  );
}

/** Pour les Gardiens inscrits avant la limite d'âge. */
function AgeScreen({ api, profile, onChange, onSignedOut }: { api: GuardianApi; profile: Profile; onChange: (p: Profile) => void; onSignedOut: () => void }) {
  const insets = useSafeAreaInsets();
  const [birth, setBirth] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const birthDate = toIsoDate(birth);

  const send = async () => {
    if (!birthDate) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api.declareAge(birthDate));
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.reason === "trop_jeune") {
        Alert.alert("Tu ne peux pas encore être Gardien", `${e.message} Ton compte est supprimé.`);
        return onSignedOut();
      }
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <KeyboardAvoidingView style={page.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={[page.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 18 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Image source={require("../../assets/logo-tile.png")} style={styles.logo} />
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">
            Vérifions ton âge
          </Text>
          <Text style={[text.sub, text.center]}>C'est une nouvelle étape. Tu ne reçois pas d'alerte en attendant.</Text>
        </View>
        <Group padded>
          <BirthDateField value={birth} onChange={setBirth} minAge={profile.minAge} />
        </Group>
        {error && <Text style={text.error}>{error}</Text>}
        <View style={styles.flex} />
        <Button title="Continuer" onPress={() => void send()} busy={busy} disabled={!birthDate} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  logo: { width: 84, height: 84, alignSelf: "center" },
  head: { gap: 6 },
  title: { fontSize: 32, fontWeight: "700", textAlign: "center", color: colors.text },
});
