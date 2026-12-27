import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ApiError, guardianApi, type Profile } from "./src/api";
import { setBackgroundTracking } from "./src/background";
import { Button, page, text } from "./src/components/ui";
import { HomeScreen } from "./src/screens/HomeScreen";
import { OnboardingScreen } from "./src/screens/OnboardingScreen";
import { WelcomeScreen } from "./src/screens/WelcomeScreen";
import { session } from "./src/session";
import { colors } from "./src/theme";

export default function App() {
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="dark" />
        <Main />
        <Splash />
      </View>
    </SafeAreaProvider>
  );
}

/** Inscription, puis étapes de vérification, puis la carte. */
function Main() {
  /** undefined : lecture du trousseau en cours. */
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const api = useMemo(() => (token ? guardianApi(token) : null), [token]);

  useEffect(() => {
    session.load().then(
      (t) => {
        setToken(t);
        // Réécrit les jetons d'une version précédente, illisibles téléphone verrouillé.
        if (t) void session.save(t);
      },
      () => setToken(null),
    );
  }, []);

  const signOut = useCallback(() => {
    void session.clear();
    void setBackgroundTracking("arret");
    setProfile(null);
    setToken(null);
  }, []);

  const load = useCallback(() => {
    if (!api) return;
    setError(null);
    api.profile().then(setProfile, (e: Error) => {
      if (e instanceof ApiError && e.status === 401) signOut();
      else setError(e.message);
    });
  }, [api, signOut]);
  useEffect(load, [load]);

  if (token === undefined) return null;
  if (!api) {
    return (
      <WelcomeScreen
        onRegistered={async (t) => {
          await session.save(t);
          setToken(t);
        }}
      />
    );
  }
  if (!profile) {
    return (
      <View style={[page.root, styles.waiting]}>
        {error && <Text style={text.error}>{error}</Text>}
        {error && <Button title="Réessayer" onPress={load} />}
      </View>
    );
  }
  if (!profile.ready) return <OnboardingScreen api={api} profile={profile} onChange={setProfile} onRefresh={load} onSignedOut={signOut} />;
  return <HomeScreen api={api} profile={profile} onChange={setProfile} onSignedOut={signOut} />;
}

/** Même démarrage que l'app principale : gris, icône et nom en capitales blanches. */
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
      <View style={styles.splashText}>
        <Text style={styles.splashName}>SHEPHERD</Text>
        <Text style={styles.splashSub}>GARDIEN</Text>
      </View>
    </Animated.View>
  );
}

/** La même taille que `imageWidth` du démarrage natif (app.json). */
const SPLASH_ICON = 110;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  waiting: { justifyContent: "center", padding: 30, gap: 16 },
  splash: { backgroundColor: colors.splash, alignItems: "center", justifyContent: "center" },
  splashIcon: { width: SPLASH_ICON, height: SPLASH_ICON },
  splashText: { position: "absolute", top: "50%", marginTop: SPLASH_ICON / 2 + 18, alignItems: "center" },
  splashName: { color: "#FFFFFF", fontSize: 40, fontWeight: "800", letterSpacing: 2.4 },
  splashSub: { color: "#FFFFFF", fontSize: 20, fontWeight: "600", letterSpacing: 6 },
});
