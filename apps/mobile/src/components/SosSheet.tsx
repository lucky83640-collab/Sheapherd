import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api, type Plan } from "../api";
import { isActive } from "../guardians/api";
import { HelpPanel } from "../guardians/HelpPanel";
import { sms114 } from "../guardians/situation";
import type { HelpAlertControl } from "../guardians/useHelpAlert";
import type { UserPosition } from "../location/useUserLocation";
import { colors, radius } from "../theme";
import { ReportForm } from "./ReportForm";

const price = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: cents % 100 ? 2 : 0 })} € / mois`;

/**
 * Espace SOS, ouvert par le bouton rouge de la carte : appels d'urgence d'abord, puis l'alerte aux Gardiens
 * (en test, si le serveur l'ouvre), puis l'abonnement.
 * Les appels ne dépendent ni du serveur ni de l'abonnement. L'alerte est suivie par l'écran de la carte,
 * pour continuer quand on referme cette feuille.
 */
export function SosSheet({
  visible,
  onClose,
  help,
  position,
}: {
  visible: boolean;
  onClose: () => void;
  help: HelpAlertControl;
  position: UserPosition | null;
}) {
  const [reporting, setReporting] = useState(false);
  const active = isActive(help.alert) || help.sending !== null;
  // Calculé au moment de l'appui, pour ne pas envoyer une position périmée.
  const sms = () => sms114(position, Date.now(), Platform.OS === "ios");
  const close = () => {
    setReporting(false);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      {active && <PinnedCalls sms={sms} />}
      <ScrollView style={styles.sheet} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.title}>{reporting ? "Signaler ici" : "Besoin d'aide ?"}</Text>
          <Pressable
            onPress={reporting ? () => setReporting(false) : close}
            accessibilityRole="button"
            accessibilityLabel={reporting ? "Revenir à l'espace SOS" : "Fermer"}
            hitSlop={12}
          >
            <Text style={styles.done}>{reporting ? "Retour" : "Fermer"}</Text>
          </Pressable>
        </View>
        {reporting ? (
          <ReportForm />
        ) : (
          <>
            {!active && <EmergencyCalls sms={sms} />}
            <HelpPanel help={help} />
            <Subscription help={help} />
            <Pressable style={styles.report} onPress={() => setReporting(true)} accessibilityRole="button">
              <Ionicons name="megaphone-outline" size={18} color={colors.primary} />
              <Text style={styles.reportText}>Signaler un incident ici</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

/** Pendant une alerte, les appels d'urgence restent en haut de l'écran, même quand on fait défiler ou qu'on écrit. */
function PinnedCalls({ sms }: { sms: () => string }) {
  const [error, setError] = useState<string | null>(null);
  const call = (url: () => string, label: string, hint: string, fallback: string, wide?: boolean) => (
    <Pressable
      style={({ pressed }) => [styles.pinned, wide && styles.pinnedWide, pressed && styles.pressed]}
      onPress={() => void Linking.openURL(url()).catch(() => setError(fallback))}
      accessibilityRole="button"
      accessibilityLabel={hint}
    >
      <Text style={styles.pinnedText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.pinnedBar}>
      <View style={styles.row}>
        {call(() => "tel:17", "Appeler le 17", "Appeler le 17, police secours", "Impossible de lancer l'appel. Compose le 17.", true)}
        {call(() => "tel:112", "112", "Appeler le 112", "Impossible de lancer l'appel. Compose le 112.")}
        {call(sms, "SMS 114", "Écrire un SMS au 114", "Impossible d'ouvrir les messages. Écris un SMS au 114.")}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

function EmergencyCalls({ sms }: { sms: () => string }) {
  const [error, setError] = useState<string | null>(null);
  const open = (url: () => string, fallback: string) => () => {
    Linking.openURL(url()).catch(() => setError(fallback));
  };
  return (
    <View style={styles.group}>
      <Pressable
        style={({ pressed }) => [styles.police, pressed && styles.pressed]}
        onPress={open(() => "tel:17", "Impossible de lancer l'appel. Compose le 17.")}
        accessibilityRole="button"
      >
        <Ionicons name="call" size={30} color="#FFFFFF" />
        <View>
          <Text style={styles.policeText}>Appeler le 17</Text>
          <Text style={styles.policeSub}>Police secours</Text>
        </View>
      </Pressable>
      <View style={styles.row}>
        <SmallCall
          icon="call-outline"
          title="112"
          sub="Urgences en Europe"
          onPress={open(() => "tel:112", "Impossible de lancer l'appel. Compose le 112.")}
        />
        <SmallCall
          icon="chatbubble-outline"
          title="SMS au 114"
          sub="Sans parler, avec ta position"
          onPress={open(sms, "Impossible d'ouvrir les messages. Écris un SMS au 114.")}
        />
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.note}>Toujours gratuit et illimité, avec ou sans abonnement.</Text>
    </View>
  );
}

function SmallCall({
  icon,
  title,
  sub,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.small, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={22} color={colors.danger} />
      <Text style={styles.smallTitle}>{title}</Text>
      <Text style={styles.smallSub}>{sub}</Text>
    </Pressable>
  );
}

/** L'abonnement. Le paiement n'est pas encore développé : seul un abonnement de test, gratuit, peut être activé. */
function Subscription({ help }: { help: HelpAlertControl }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .plans()
      .then((plans) => {
        setPlan(plans.find((p) => p.id === "protection") ?? null);
        setFailed(false);
      })
      .catch(() => setFailed(true));
    // Relu quand la connexion revient.
  }, [help.availability]);

  if (failed && !plan) return <Text style={styles.note}>L'abonnement ne peut pas s'afficher sans connexion.</Text>;
  if (!plan) return null;
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.planName}>Abonnement {plan.name}</Text>
        <Text style={styles.price}>{price(plan.priceCentsPerMonth)}</Text>
      </View>
      <Text style={styles.planText}>
        En cas de danger, tu préviens les Gardiens proches de toi : des personnes qui se sont proposées pour aider.
      </Text>
      {plan.features.map((f) => (
        <View key={f} style={styles.feature}>
          <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
          <Text style={styles.featureText}>{f}</Text>
        </View>
      ))}
      {help.availability === "ouvert" ? (
        <TestSubscription help={help} />
      ) : (
        <View style={styles.subscribe} accessibilityRole="button" accessibilityState={{ disabled: true }}>
          <Text style={styles.subscribeText}>S'abonner : bientôt disponible</Text>
        </View>
      )}
      <Text style={styles.note}>
        L'alerte aux Gardiens n'est pas encore un vrai service, et le paiement est en préparation. En cas de danger, appelle le 17.
      </Text>
    </View>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

function TestSubscription({ help }: { help: HelpAlertControl }) {
  const s = help.subscription;
  const [code, setCode] = useState("");
  if (!s?.active) {
    const missing = help.needsCode && !code.trim();
    return (
      <>
        {help.needsCode && (
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={setCode}
            placeholder="Code d'essai"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={200}
            accessibilityLabel="Code d'essai"
          />
        )}
        <Pressable
          style={({ pressed }) => [styles.testButton, (pressed || help.busy || missing) && styles.pressed]}
          onPress={() => void help.subscribeTest(code)}
          disabled={help.busy || missing}
          accessibilityRole="button"
        >
          <Text style={styles.testButtonText}>Activer l'abonnement de test (gratuit)</Text>
        </Pressable>
        {help.error && <Text style={styles.error}>{help.error}</Text>}
      </>
    );
  }
  const alert = isActive(help.alert)
    ? "Une alerte est en cours."
    : s.alert.allowed
      ? "Ton alerte du mois est disponible."
      : s.alert.reason === "plainte_requise"
        ? "Indique ta plainte pour pouvoir lancer une autre alerte."
        : "Ton alerte du mois est utilisée. La prochaine arrive le 1er du mois.";
  return (
    <View style={styles.active}>
      <Text style={styles.activeTitle}>Abonnement de test actif</Text>
      <Text style={styles.planText}>
        {alert} {s.endsAt ? `L'abonnement s'arrête le ${day(s.endsAt)}.` : "Rien n'est payé."}
      </Text>
      <Pressable onPress={() => void (s.endsAt ? help.subscribeTest() : help.unsubscribe())} disabled={help.busy} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.done}>{s.endsAt ? "Le garder" : "Arrêter l'abonnement"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 20, paddingBottom: 40, gap: 18 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  title: { fontSize: 28, fontWeight: "700", color: colors.text },
  done: { fontSize: 17, fontWeight: "600", color: colors.primary },
  group: { gap: 10 },
  pinnedBar: { backgroundColor: colors.surfaceMuted, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6, gap: 8 },
  pinned: { flex: 1, minHeight: 54, borderRadius: radius.button, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  pinnedWide: { flex: 2 },
  pinnedText: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
  police: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    paddingVertical: 20,
  },
  policeText: { color: "#FFFFFF", fontSize: 24, fontWeight: "700" },
  policeSub: { color: "#FFFFFF", fontSize: 15 },
  row: { flexDirection: "row", gap: 10 },
  small: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, gap: 3, alignItems: "flex-start" },
  smallTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  smallSub: { fontSize: 13, color: colors.muted },
  pressed: { opacity: 0.7 },
  note: { fontSize: 13, color: colors.muted, textAlign: "center" },
  error: { color: colors.danger, textAlign: "center" },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 10 },
  planName: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.text },
  price: { fontSize: 17, fontWeight: "600", color: colors.primary },
  planText: { fontSize: 15, lineHeight: 21, color: colors.text },
  feature: { flexDirection: "row", gap: 8 },
  featureText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.text },
  subscribe: { backgroundColor: colors.surfaceMuted, borderRadius: radius.button, padding: 14, alignItems: "center" },
  active: { backgroundColor: colors.primarySoft, borderRadius: radius.button, padding: 14, gap: 6 },
  activeTitle: { fontSize: 17, fontWeight: "600", color: colors.text },
  input: { backgroundColor: colors.surfaceMuted, borderRadius: radius.button, padding: 13, fontSize: 16, color: colors.text },
  testButton: { borderRadius: radius.button, backgroundColor: colors.primary, padding: 15, alignItems: "center" },
  testButtonText: { textAlign: "center", color: "#FFFFFF", fontSize: 17, fontWeight: "600" },
  subscribeText: { fontSize: 17, fontWeight: "600", color: colors.muted },
  report: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 8 },
  reportText: { fontSize: 16, color: colors.primary },
});
