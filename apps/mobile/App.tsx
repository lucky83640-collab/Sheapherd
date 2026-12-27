import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { APP_NAME } from "./src/appName";
import { MapScreen } from "./src/screens/MapScreen";
import { colors } from "./src/theme";

/** Un seul écran, comme Kamto : la carte. Le reste s'ouvre par-dessus. */
export default function App() {
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="dark" />
        <MapScreen />
        <Splash />
      </View>
    </SafeAreaProvider>
  );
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
      <Text style={styles.splashName}>{APP_NAME.toUpperCase()}</Text>
    </Animated.View>
  );
}

/** Taille de l'icône au démarrage, la même que `imageWidth` du démarrage natif (app.json). */
const SPLASH_ICON = 110;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  splash: { backgroundColor: colors.splash, alignItems: "center", justifyContent: "center" },
  splashIcon: {
    width: SPLASH_ICON,
    height: SPLASH_ICON,
  },
  // Hors du flux : l'icône reste au centre exact, comme sur le démarrage natif.
  splashName: { position: "absolute", top: "50%", marginTop: SPLASH_ICON / 2 + 18, color: "#FFFFFF", fontSize: 40, fontWeight: "800", letterSpacing: 2.4 },
});
