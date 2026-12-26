import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { MapScreen } from "./src/screens/MapScreen";
import { PlansScreen } from "./src/screens/PlansScreen";
import { ReportScreen } from "./src/screens/ReportScreen";
import { SosScreen } from "./src/screens/SosScreen";
import { colors } from "./src/theme";

const TABS = [
  { id: "carte", label: "Carte", icon: "map", iconOff: "map-outline" },
  { id: "signaler", label: "Signaler", icon: "megaphone", iconOff: "megaphone-outline" },
  { id: "sos", label: "SOS", icon: "alert-circle", iconOff: "alert-circle-outline" },
  { id: "abonnement", label: "Abonnement", icon: "star", iconOff: "star-outline" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function App() {
  const [tab, setTab] = useState<TabId>("carte");

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={["bottom"]}>
        <StatusBar style="dark" />
        <View style={styles.content}>
          {tab === "carte" && <MapScreen />}
          {tab === "signaler" && (
            <Page>
              <ReportScreen />
            </Page>
          )}
          {tab === "sos" && (
            <Page>
              <SosScreen />
            </Page>
          )}
          {tab === "abonnement" && (
            <Page>
              <PlansScreen />
            </Page>
          )}
        </View>
        <View style={styles.tabBar} accessibilityRole="tablist">
          {TABS.map((t) => {
            const active = tab === t.id;
            const color = t.id === "sos" ? colors.danger : active ? colors.primary : "#999999";
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                style={styles.tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons name={active ? t.icon : t.iconOff} size={25} color={color} />
                <Text style={[styles.tabLabel, { color }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Splash />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** Les écrans autres que la carte commencent sous la barre d'état. */
function Page({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.page, { paddingTop: insets.top }]}>{children}</View>;
}

/** Écran de démarrage gris (systemGray), icône de l'app et nom en capitales blanches, comme dans Kamto. */
function Splash() {
  const opacity = useRef(new Animated.Value(1)).current;
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(
      () => Animated.timing(opacity, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setDone(true)),
      900,
    );
    return () => clearTimeout(t);
  }, [opacity]);
  if (done) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.splash, { opacity }]} pointerEvents="none">
      <Image source={require("./assets/logo-tile.png")} style={styles.splashIcon} />
      <Text style={styles.splashName}>SHEAPHERD</Text>
    </Animated.View>
  );
}

/** Taille de l'icône au démarrage, la même que `imageWidth` du démarrage natif (app.json). */
const SPLASH_ICON = 110;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.surfaceMuted },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "rgba(249, 249, 249, 0.96)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0, 0, 0, 0.3)",
    paddingTop: 6,
  },
  tab: { flex: 1, alignItems: "center", gap: 2, paddingBottom: 4 },
  tabLabel: { fontSize: 10, fontWeight: "500" },
  splash: { backgroundColor: colors.splash, alignItems: "center", justifyContent: "center" },
  splashIcon: {
    width: SPLASH_ICON,
    height: SPLASH_ICON,
  },
  // Hors du flux : l'icône reste au centre exact, comme sur le démarrage natif.
  splashName: { position: "absolute", top: "50%", marginTop: SPLASH_ICON / 2 + 18, color: "#FFFFFF", fontSize: 40, fontWeight: "800", letterSpacing: 2.4 },
});
