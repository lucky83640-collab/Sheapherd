import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, radius } from "../theme";
import type { HelpAlertControl } from "./useHelpAlert";

type Tone = "neutral" | "warning" | "good";

/** Alerte aux Gardiens dans l'espace SOS. Toujours sous les appels d'urgence, toujours marquée « TEST ». */
export function HelpPanel({ help }: { help: HelpAlertControl }) {
  const [firstName, setFirstName] = useState("");
  const { alert, situation, blocked, sending } = help;
  const guardian = alert?.guardian;
  const name = guardian?.firstName;
  const left = alert?.guardianLeft === true;

  // Fermé, et aucune alerte à suivre : rien à proposer. Injoignable, en revanche, il faut le dire.
  if ((help.availability === "ferme" || help.availability === "inconnu") && situation === "aucune" && !sending && !help.error) return null;

  const limited = blocked === "limite_mensuelle" || (help.subscription?.active && help.subscription.alert.reason === "limite_mensuelle");
  // L'erreur s'affiche alors sous le bouton d'abonnement, à côté du champ concerné.
  const subscribing = help.availability === "ouvert" && situation === "aucune" && !sending && !help.canLaunch;
  const unreachable = help.availability === "injoignable" && (
    <State tone="warning" title="Pas de connexion au serveur" text="L'alerte ne peut pas partir pour l'instant. Appelle le 17, ou écris au 114 par SMS." />
  );
  let body: ReactNode;
  if (sending?.phase === "annulation") {
    body = (
      <>
        <State
          tone={sending.failures > 0 ? "warning" : "neutral"}
          waiting
          title="Annulation en cours…"
          text={sending.failures > 0 ? "Pas de réponse du serveur. L'alerte est peut-être partie : on réessaie de l'annuler." : "On vérifie qu'aucune alerte n'est partie."}
        />
        <Action title="Relancer une alerte" onPress={() => help.launch(firstName)} />
      </>
    );
  } else if (sending) {
    body = (
      <>
        {sending.failures > 0 ? (
          <State
            tone="warning"
            waiting
            title="Alerte pas confirmée"
            text="Pas de réponse du serveur : ne compte pas dessus et appelle le 17. On réessaie sans arrêt."
          />
        ) : (
          <State
            tone="neutral"
            waiting
            title={sending.phase === "position" ? "Recherche de ta position…" : "Envoi en cours…"}
            text="L'alerte n'est pas encore partie. En danger, appelle le 17."
          />
        )}
        <Action title="Annuler" onPress={help.cancelSending} />
      </>
    );
  } else if (situation === "aucune" && !help.canLaunch) {
    body = unreachable || <Text style={styles.text}>Elle fait partie de l'abonnement. Active l'abonnement de test ci-dessous : il est gratuit.</Text>;
  } else if (situation === "aucune" && limited) {
    body = (
      <>
        <State
          tone="warning"
          title="Alerte du mois déjà utilisée"
          text="Tu as droit à une alerte par mois. Le 17 reste disponible."
        />
        <Action title="Recommencer le test à zéro" onPress={help.restartTest} busy={help.busy} />
      </>
    );
  } else if (situation === "aucune") {
    body = (
      <>
        {unreachable}
        <Text style={styles.text}>
          Ta position approximative est envoyée aux Gardiens qui essaient l'app à moins de {help.maxMeters} m. Celui qui vient reçoit ta position exacte,
          même si ton écran est verrouillé, jusqu'à la fin de l'alerte. Il se peut que personne ne réponde.
        </Text>
        <TextInput
          style={styles.input}
          value={firstName}
          onChangeText={setFirstName}
          placeholder="Ton prénom (facultatif)"
          placeholderTextColor={colors.muted}
          maxLength={40}
          accessibilityLabel="Ton prénom"
        />
        <Action primary title={unreachable ? "Essayer quand même" : "Lancer une alerte de test"} onPress={() => help.launch(firstName)} busy={help.busy} />
      </>
    );
  } else if (situation === "recherche") {
    body = (
      <>
        <State
          tone="neutral"
          waiting
          title={left ? "Le Gardien ne vient plus" : "Personne n'a encore accepté"}
          text={
            left
              ? "On cherche quelqu'un d'autre. N'attends pas : en danger, appelle le 17."
              : "Ton alerte est partie. N'attends pas une réponse : en danger, appelle le 17."
          }
        />
        <Action title="Arrêter l'alerte" onPress={help.stop} busy={help.busy} />
      </>
    );
  } else if (situation === "personne") {
    body = (
      <>
        <State
          tone="warning"
          title={left ? "Le Gardien ne vient plus" : "Aucun Gardien n'a encore accepté"}
          text={`Personne ne vient pour l'instant. En danger, appelle le 17 ou le 112. On cherche encore à moins de ${help.maxMeters} m.`}
        />
        <Action title="Arrêter l'alerte" onPress={help.stop} busy={help.busy} />
      </>
    );
  } else if (situation === "inconnue") {
    body = (
      <>
        <State tone="warning" title="Connexion perdue" text="On ne sait pas si un Gardien vient. Ne compte pas dessus : appelle le 17." />
        <Action title="Arrêter l'alerte" onPress={help.stop} busy={help.busy} />
      </>
    );
  } else if (situation === "perdue") {
    body = (
      <>
        <State tone="warning" title="Alerte interrompue" text="Le serveur n'a plus ton alerte : personne ne vient. Appelle le 17." />
        <Action title="Revenir" onPress={help.dismiss} />
      </>
    );
  } else if (situation === "en_route" || situation === "sur_place" || situation === "silencieux") {
    const minutes = guardian?.minutes;
    body = (
      <>
        {situation === "silencieux" ? (
          <State tone="warning" title={`Plus de nouvelles de ${name}`} text="On ne sait pas si ce Gardien vient encore. Appelle le 17." />
        ) : situation === "sur_place" ? (
          <State tone="good" title={`${name} est près de toi`} text="Demande-lui le mot commun avant de lui faire confiance." />
        ) : (
          <State
            tone="good"
            title={`${name} a accepté`}
            text={`${minutes ? `Arrivée dans environ ${minutes} min` : "Ce Gardien est en route"}. Ce n'est pas garanti : en danger, appelle le 17.`}
          />
        )}
        <View style={styles.word}>
          <Text style={styles.wordLabel}>Mot commun</Text>
          <Text style={styles.wordText}>{alert!.codeWord}</Text>
        </View>
        <Messages help={help} />
        <Action title="Je suis en sécurité, arrêter" onPress={help.stop} busy={help.busy} />
      </>
    );
  } else {
    body = <Ended help={help} />;
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Alerte aux Gardiens</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>TEST</Text>
        </View>
      </View>
      <Text style={styles.testNote}>C'est un essai, pas un vrai service de secours. En danger, appelle le 17.</Text>
      {body}
      {help.error && !subscribing && (
        <Text style={styles.error} accessibilityLiveRegion="assertive">
          {help.error} En danger, appelle le 17.
        </Text>
      )}
      {help.fixInSettings && <Action title="Ouvrir les réglages" onPress={() => Linking.openSettings()} />}
    </View>
  );
}

/** Après l'alerte : confirmer l'aide, puis indiquer la plainte. */
function Ended({ help }: { help: HelpAlertControl }) {
  const [reference, setReference] = useState("");
  const { alert, situation } = help;
  if (alert?.helped && alert.helped.confirmed === null) {
    return (
      <>
        <State tone="neutral" title="L'aide est terminée" text="Est-ce que le Gardien est venu t'aider ?" />
        <View style={styles.row}>
          <Action title="Oui" primary onPress={() => help.confirm(true)} busy={help.busy} grow />
          <Action title="Non" onPress={() => help.confirm(false)} busy={help.busy} grow />
        </View>
      </>
    );
  }
  if (alert?.complaintRequired) {
    return (
      <>
        <State
          tone="neutral"
          title="As-tu porté plainte ?"
          text="C'est obligatoire avant de lancer une autre alerte. Pour ce test, écris n'importe quel numéro, pas celui d'une vraie plainte."
        />
        <TextInput
          style={styles.input}
          value={reference}
          onChangeText={setReference}
          placeholder="Numéro de la plainte"
          placeholderTextColor={colors.muted}
          maxLength={100}
          accessibilityLabel="Numéro de la plainte"
        />
        <Action primary title="Enregistrer" onPress={() => help.complaint(reference.trim())} busy={help.busy} disabled={reference.trim().length < 3} />
        <Action title="Plus tard" onPress={help.dismiss} />
      </>
    );
  }
  return (
    <>
      {situation === "sans_reponse" ? (
        <State tone="warning" title="Aucun Gardien n'a répondu" text="Personne ne vient. Si tu es en danger, appelle le 17 ou le 112. Cette alerte ne compte pas." />
      ) : situation === "arretee" ? (
        <State tone="neutral" title="Alerte arrêtée" text="Plus personne n'est en route." />
      ) : (
        <State tone="good" title="C'est noté, merci" text="Ta plainte est enregistrée." />
      )}
      <Action title="Fermer" onPress={help.dismiss} />
    </>
  );
}

function Messages({ help }: { help: HelpAlertControl }) {
  const [draft, setDraft] = useState("");
  return (
    <View style={styles.messages}>
      {help.alert!.messages.slice(-5).map((m, i) => (
        <Text key={i} style={styles.text}>
          <Text style={styles.bold}>{m.from === "personne" ? "Toi" : help.alert!.guardian?.firstName} : </Text>
          {m.text}
        </Text>
      ))}
      <View style={styles.row}>
        <TextInput
          style={[styles.input, styles.grow]}
          value={draft}
          onChangeText={setDraft}
          placeholder="Écrire au Gardien"
          placeholderTextColor={colors.muted}
          maxLength={500}
          accessibilityLabel="Message au Gardien"
        />
        <Pressable
          style={[styles.send, !draft.trim() && styles.disabled]}
          disabled={!draft.trim() || help.busy}
          onPress={async () => {
            if (await help.send(draft.trim())) setDraft("");
          }}
          accessibilityRole="button"
          accessibilityLabel="Envoyer le message"
        >
          <Ionicons name="arrow-up" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}

function State({ tone, title, text, waiting }: { tone: Tone; title: string; text: string; waiting?: boolean }) {
  const icon = tone === "good" ? "checkmark-circle" : tone === "warning" ? "warning" : "information-circle";
  const color = tone === "good" ? "#248A3D" : tone === "warning" ? colors.danger : colors.primary;
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      {waiting ? <ActivityIndicator color={color} /> : <Ionicons name={icon} size={26} color={color} />}
      <View style={styles.grow}>
        <Text style={[styles.stateTitle, tone === "warning" && { color }]}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
      </View>
    </View>
  );
}

function Action({
  title,
  onPress,
  primary,
  busy,
  disabled,
  grow,
}: {
  title: string;
  onPress: () => unknown;
  primary?: boolean;
  busy?: boolean;
  disabled?: boolean;
  grow?: boolean;
}) {
  return (
    <Pressable
      onPress={() => void onPress()}
      disabled={busy || disabled}
      style={({ pressed }) => [styles.action, primary && styles.primary, grow && styles.grow, (pressed || busy || disabled) && styles.disabled]}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy || disabled }}
    >
      <Text style={[styles.actionText, primary && styles.primaryText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  title: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.text },
  badge: { backgroundColor: "#FF9500", borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  badgeText: { fontSize: 13, fontWeight: "800", color: "#000000", letterSpacing: 0.5 },
  testNote: { fontSize: 14, lineHeight: 19, color: colors.muted },
  text: { fontSize: 15, lineHeight: 21, color: colors.text },
  bold: { fontWeight: "600" },
  state: { flexDirection: "row", gap: 12, alignItems: "center" },
  stateTitle: { fontSize: 18, fontWeight: "700", color: colors.text },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", gap: 10 },
  word: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.primarySoft, borderRadius: radius.button, padding: 13 },
  wordLabel: { fontSize: 15, color: colors.text },
  wordText: { fontSize: 22, fontWeight: "800", letterSpacing: 1, color: colors.primary },
  messages: { gap: 8 },
  input: { backgroundColor: colors.surfaceMuted, borderRadius: radius.button, padding: 13, fontSize: 16, color: colors.text },
  send: { width: 48, borderRadius: radius.button, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  action: { borderRadius: radius.button, backgroundColor: colors.surfaceMuted, padding: 14, alignItems: "center" },
  actionText: { fontSize: 17, fontWeight: "600", color: colors.primary },
  primary: { backgroundColor: colors.primary },
  primaryText: { color: "#FFFFFF" },
  disabled: { opacity: 0.5 },
  error: { fontSize: 15, color: colors.danger, textAlign: "center" },
});
