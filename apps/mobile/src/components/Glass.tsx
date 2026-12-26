import { BlurView } from "expo-blur";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { colors, outline, radius, shadow } from "../theme";

/** Panneau crème à contour noir posé sur la carte, légèrement translucide. */
export function Glass({
  children,
  style,
  rounded = radius.card,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  rounded?: number;
}) {
  return (
    <View style={[styles.shadow, { borderRadius: rounded }, style]}>
      <View style={[styles.clip, { borderRadius: rounded }]}>
        <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.glass }]} />
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { borderRadius: radius.card, ...shadow },
  clip: { borderRadius: radius.card, overflow: "hidden", ...outline },
});
