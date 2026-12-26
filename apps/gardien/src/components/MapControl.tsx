import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { colors, radius } from "../theme";

/** Bouton carré arrondi des contrôles de carte (bleu plein pour l'action principale). */
export function MapControl({
  icon,
  label,
  onPress,
  primary,
  busy,
  selected,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  primary?: boolean;
  busy?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.ctrl, primary && styles.primary, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
    >
      {busy ? (
        <ActivityIndicator color={primary ? "#FFFFFF" : colors.primary} />
      ) : (
        <Ionicons name={icon} size={22} color={primary ? "#FFFFFF" : colors.primary} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ctrl: {
    width: 50,
    height: 44,
    borderRadius: radius.control,
    backgroundColor: colors.control,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: colors.primary },
  pressed: { opacity: 0.7 },
});
