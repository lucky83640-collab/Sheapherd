import { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, Text, View } from "react-native";
import { APP_NAME } from "../appName";
import { colors } from "../theme";
import { Glass } from "./Glass";

/** Bandeau façon notification iOS, affiché quand on change de niveau de vigilance. */
export function ZoneToast({ message, top }: { message: { id: number; text: string } | null; top: number }) {
  const y = useRef(new Animated.Value(-400)).current;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!message) return;
    // Hors de l'écran, quelle que soit la hauteur à laquelle l'alerte s'affiche.
    const hidden = -(top + 160);
    setVisible(true);
    y.setValue(hidden);
    Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
    const t = setTimeout(
      () =>
        Animated.timing(y, { toValue: hidden, duration: 300, useNativeDriver: true }).start(
          ({ finished }) => finished && setVisible(false),
        ),
      4500,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, y]);

  if (!message || !visible) return null;
  return (
    <Animated.View style={[styles.wrap, { top, transform: [{ translateY: y }] }]} accessibilityLiveRegion="assertive">
      <Glass rounded={22}>
        <View style={styles.row}>
          <Image source={require("../../assets/logo-tile.png")} style={styles.icon} />
          <View style={styles.flex}>
            <View style={styles.head}>
              <Text style={styles.app}>{APP_NAME.toUpperCase()}</Text>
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
  icon: { width: 38, height: 38 },
  flex: { flex: 1 },
  head: { flexDirection: "row", justifyContent: "space-between" },
  app: { fontWeight: "600", fontSize: 13, color: colors.text },
  when: { fontSize: 13, color: colors.muted },
  body: { fontSize: 15, color: colors.text },
});
