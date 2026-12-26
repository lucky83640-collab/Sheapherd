import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { colors, outline, radius } from "../theme";

/** Bouton carré arrondi des contrôles de carte (bois pour l'action principale, acier pour les autres). */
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
        <ActivityIndicator color={primary ? colors.onPrimary : colors.ink} />
      ) : (
        <Ionicons name={icon} size={22} color={primary ? colors.onPrimary : colors.ink} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ctrl: {
    width: 50,
    height: 44,
    borderRadius: radius.control,
    backgroundColor: colors.steel,
    ...outline,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: colors.primary },
  pressed: { opacity: 0.7 },
});
