import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { MapScreen } from "./src/screens/MapScreen";
import { ReportScreen } from "./src/screens/ReportScreen";
import { SosScreen } from "./src/screens/SosScreen";
import { PlansScreen } from "./src/screens/PlansScreen";
import { colors } from "./src/theme";

const TABS = [
  { id: "carte", label: "Carte" },
  { id: "signaler", label: "Signaler" },
  { id: "sos", label: "SOS" },
  { id: "abonnement", label: "Abonnement" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function App() {
  const [tab, setTab] = useState<TabId>("carte");

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar style="auto" />
        <View style={styles.content}>
          {tab === "carte" && <MapScreen />}
          {tab === "signaler" && <ReportScreen />}
          {tab === "sos" && <SosScreen />}
          {tab === "abonnement" && <PlansScreen />}
        </View>
        <View style={styles.tabBar}>
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t.id }}
            >
              <Text style={[styles.tabLabel, tab === t.id && styles.tabActive, t.id === "sos" && styles.sos]}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
  tabBar: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  tab: { flex: 1, paddingVertical: 14, alignItems: "center" },
  tabLabel: { color: colors.muted, fontWeight: "600" },
  tabActive: { color: colors.primary },
  sos: { color: colors.danger },
});
