import { useEffect, useRef } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { colors, outline } from "../theme";
import { Glass } from "./Glass";

/** Bandeau façon notification iOS, affiché quand on change de niveau de vigilance. */
export function ZoneToast({ message, top }: { message: { id: number; text: string } | null; top: number }) {
  const y = useRef(new Animated.Value(-200)).current;

  useEffect(() => {
    if (!message) return;
    Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
    const t = setTimeout(() => Animated.timing(y, { toValue: -200, duration: 300, useNativeDriver: true }).start(), 4500);
    return () => clearTimeout(t);
  }, [message, y]);

  if (!message) return null;
  return (
    <Animated.View style={[styles.wrap, { top, transform: [{ translateY: y }] }]} accessibilityLiveRegion="assertive">
      <Glass rounded={22}>
        <View style={styles.row}>
          <View style={styles.icon}>
            <Image source={require("../../assets/logo-mark.png")} style={styles.logo} resizeMode="contain" />
          </View>
          <View style={styles.flex}>
            <View style={styles.head}>
              <Text style={styles.app}>SHEAPHERD</Text>
              <Text style={styles.when}>maintenant</Text>
            </View>
            <Text style={styles.body}>{message.text}</Text>
          </View>
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 10, right: 10, zIndex: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: colors.surface,
    ...outline,
    alignItems: "center",
    justifyContent: "center",
  },
  logo: { width: 32, height: 32 },
  flex: { flex: 1 },
  head: { flexDirection: "row", justifyContent: "space-between" },
  app: { fontWeight: "800", letterSpacing: 0.6, fontSize: 13, color: colors.text },
  when: { fontSize: 13, color: colors.muted },
  body: { fontSize: 15, color: colors.text },
});
