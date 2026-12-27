import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as Location from "expo-location";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { ZoneWidget } from "../../modules/zone-widget";
import type { VigilanceSource } from "../api";
import { WidgetSettings } from "../components/WidgetSettings";
import { LOCATION_PRIVACY } from "../privacy";
import { colors } from "../theme";
import { LinkRow, Section, SegmentedRow, ToggleRow } from "./FormRows";
import { ALERT_LEVELS, type AppSettings } from "./settings";

type Page = "widget" | "privacy" | "sources";

const PAGE_TITLES: Record<Page, string> = {
  widget: "Widget",
  privacy: "Vie privée",
  sources: "Sources des données",
};

/** Sources qui ne dépendent pas de la zone affichée : celles des zones viennent du serveur. */
const OTHER_SOURCES: { label: string; url: string }[] = [
  { label: "Rues et caméras des trajets : © contributeurs OpenStreetMap (ODbL)", url: "https://www.openstreetmap.org/copyright" },
  { label: "Recherche d'adresses : IGN, Base Adresse Nationale", url: "https://adresse.data.gouv.fr" },
];

/**
 * Page Réglages, sur le modèle de Kamto : feuille ouverte par l'engrenage de la carte, formulaire iOS, « Terminé ».
 * L'abonnement reste dans l'espace SOS, et le jour ou la nuit sont choisis par l'app.
 */
export function SettingsSheet({
  visible,
  onClose,
  settings,
  onChange,
  sources,
  onAskLocation,
}: {
  visible: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChange: (change: Partial<AppSettings>) => void;
  /** Sources des zones affichées, ou null si la carte n'a encore rien chargé. */
  sources: VigilanceSource[] | null;
  /** Demande la position la première fois, avec le suivi de la carte. */
  onAskLocation: () => Promise<void>;
}) {
  const [page, setPage] = useState<Page | null>(null);
  useEffect(() => {
    if (visible) setPage(null);
  }, [visible]);

  // Sur Android, le bouton retour revient d'abord à la liste. Sur iPhone, ce signal est le glissement qui ferme tout.
  const onRequestClose = () => (page && Platform.OS === "android" ? setPage(null) : onClose());

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onRequestClose}>
      <View style={styles.sheet}>
        <Header title={page ? PAGE_TITLES[page] : "Réglages"} onBack={page ? () => setPage(null) : undefined} onDone={onClose} />
        {/* La liste reste en place sous la page ouverte, pour garder sa position au retour. */}
        <View style={styles.flex}>
          <ScrollView
            contentContainerStyle={styles.content}
            accessibilityElementsHidden={page !== null}
            importantForAccessibility={page ? "no-hide-descendants" : "auto"}
          >
            <Section title="Carte">
              <ToggleRow
                label="Afficher les zones de vigilance"
                value={settings.showZones}
                onChange={(showZones) => onChange({ showZones })}
              />
              <ToggleRow
                label="Afficher la légende"
                value={settings.showLegend}
                onChange={(showLegend) => onChange({ showLegend })}
              />
            </Section>

            <Section
              title="Alertes"
              footer="Un bandeau s'affiche quand tu entres dans une zone ou que tu la quittes, tant que l'app est ouverte."
            >
              <ToggleRow
                label="M'avertir dans une zone de vigilance"
                value={settings.zoneAlerts}
                onChange={(zoneAlerts) => onChange({ zoneAlerts })}
              />
              {settings.zoneAlerts && (
                <SegmentedRow
                  label="À partir du niveau"
                  choices={ALERT_LEVELS}
                  value={settings.alertLevel}
                  onChange={(alertLevel) => onChange({ alertLevel })}
                />
              )}
              {settings.zoneAlerts && (
                <ToggleRow
                  label="Vibrer dès le niveau élevé"
                  value={settings.vibration}
                  onChange={(vibration) => onChange({ vibration })}
                />
              )}
            </Section>

            {ZoneWidget && (
              <Section title="Widget">
                <LinkRow label="Ajouter et mettre à jour le widget" onPress={() => setPage("widget")} />
              </Section>
            )}

            <Section title="Position">
              <LocationRow onAskLocation={onAskLocation} />
              <LinkRow label="Ce que devient ta position" onPress={() => setPage("privacy")} />
            </Section>

            <Section title="À propos">
              <LinkRow label="Sources des données" onPress={() => setPage("sources")} />
              <LinkRow label="Version" value={Constants.expoConfig?.version ?? "inconnue"} />
            </Section>
          </ScrollView>

          {page && (
            <SubPage key={page}>
              {page === "widget" && <WidgetSettings />}
              {page === "privacy" && (
                <Section>
                  <Text style={styles.text}>{LOCATION_PRIVACY}</Text>
                </Section>
              )}
              {page === "sources" && <Sources sources={sources} />}
            </SubPage>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Header({ title, onBack, onDone }: { title: string; onBack?: () => void; onDone: () => void }) {
  return (
    <View style={styles.header}>
      <View style={styles.headerSide}>
        {onBack && (
          <Pressable style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Retour aux réglages" hitSlop={12}>
            <Ionicons name="chevron-back" size={24} color={colors.primary} />
          </Pressable>
        )}
      </View>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.headerSide, styles.headerRight]}>
        <Pressable onPress={onDone} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.done}>Terminé</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Page ouverte depuis la liste : elle arrive par la droite, comme dans les réglages d'iOS. */
function SubPage({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(width)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: 0, duration: 250, useNativeDriver: true }).start();
  }, [x]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.sheet, { transform: [{ translateX: x }] }]}>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
    </Animated.View>
  );
}

/** État réel de l'autorisation du téléphone, relu au retour des réglages d'iOS. */
function LocationRow({ onAskLocation }: { onAskLocation: () => Promise<void> }) {
  const [state, setState] = useState<{ label: string; canAsk: boolean } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [services, perm] = await Promise.all([
        Location.hasServicesEnabledAsync(),
        Location.getForegroundPermissionsAsync(),
      ]);
      const canAsk = services && !perm.granted && perm.canAskAgain;
      if (!services) setState({ label: "Désactivée", canAsk });
      else if (!perm.granted) setState({ label: canAsk ? "À autoriser" : "Refusée", canAsk });
      else if (perm.ios?.accuracy === "reduced" || perm.android?.accuracy === "coarse") {
        setState({ label: "Approximative", canAsk });
      } else setState({ label: perm.ios?.scope === "always" ? "Toujours" : "App active", canAsk });
    } catch {
      setState({ label: "Inconnue", canAsk: false });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener("change", (s) => s === "active" && void refresh());
    return () => sub.remove();
  }, [refresh]);

  const onPress = async () => {
    if (state?.canAsk) {
      await onAskLocation();
      await refresh();
    } else await Linking.openSettings();
  };

  return <LinkRow label="Autorisation" value={state?.label} external={!state?.canAsk} onPress={() => void onPress()} />;
}

function Sources({ sources }: { sources: VigilanceSource[] | null }) {
  const open = (url?: string) => (url ? () => void Linking.openURL(url).catch(() => {}) : undefined);
  return (
    <>
      {sources ? (
        <Section title="Zones de vigilance" footer="Pour la partie de la carte affichée en ce moment.">
          {sources.map((s) => (
            <LinkRow key={s.label} label={s.demo ? `${s.label} (démo)` : s.label} external onPress={open(s.url)} />
          ))}
        </Section>
      ) : (
        <Text style={styles.note}>Les sources des zones s'afficheront ici quand la carte les aura chargées.</Text>
      )}
      <Section title="Trajets et adresses">
        {OTHER_SOURCES.map((s) => (
          <LinkRow key={s.label} label={s.label} external onPress={open(s.url)} />
        ))}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, overflow: "hidden" },
  sheet: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 48, gap: 26 },
  header: { minHeight: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 },
  headerSide: { width: 76 },
  headerRight: { alignItems: "flex-end" },
  back: { alignSelf: "flex-start", marginLeft: -6 },
  title: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600", color: colors.text },
  done: { fontSize: 17, fontWeight: "600", color: colors.primary },
  text: { padding: 16, fontSize: 16, lineHeight: 23, color: colors.text },
  note: { fontSize: 15, lineHeight: 21, color: colors.muted, marginHorizontal: 16 },
});
