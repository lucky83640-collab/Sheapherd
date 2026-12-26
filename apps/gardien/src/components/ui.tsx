import { Ionicons } from "@expo/vector-icons";
import { Fragment, type ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { colors, radius } from "../theme";

export type Icon = keyof typeof Ionicons.glyphMap;

/** Carte blanche d'une liste iOS, avec un filet entre les lignes. */
export function Group({ children, padded }: { children: ReactNode; padded?: boolean }) {
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  if (padded) return <View style={[styles.group, styles.padded]}>{children}</View>;
  return (
    <View style={styles.group}>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={styles.separator} />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

export function Row({
  icon,
  color,
  title,
  sub,
  right,
  onPress,
}: {
  icon: Icon;
  color: string;
  title: string;
  sub?: string;
  right?: ReactNode;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.tile, { backgroundColor: color }]}>
        <Ionicons name={icon} size={19} color="#FFFFFF" />
      </View>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={17} color="#C4C4C7" /> : null)}
    </Pressable>
  );
}

export const Done = () => <Ionicons name="checkmark-circle" size={24} color={colors.success} accessibilityLabel="Fait" />;

export function Button({
  title,
  onPress,
  icon,
  kind = "primary",
  busy,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  icon?: Icon;
  kind?: "primary" | "soft" | "plain" | "danger" | "plainDanger";
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const color = kind === "primary" || kind === "danger" ? "#FFFFFF" : kind === "plainDanger" ? colors.danger : colors.primary;
  const backgroundColor = { primary: colors.primary, danger: colors.danger, soft: colors.primarySoft, plain: colors.surface, plainDanger: colors.surface }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [styles.button, { backgroundColor }, (pressed || disabled) && styles.pressed, style]}
    >
      {busy ? <ActivityIndicator color={color} /> : icon ? <Ionicons name={icon} size={19} color={color} /> : null}
      <Text style={[styles.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

export function Note({ icon, color, children }: { icon: Icon; color: string; children: ReactNode }) {
  return (
    <View style={styles.note}>
      <Ionicons name={icon} size={20} color={color} />
      <Text style={styles.noteText}>{children}</Text>
    </View>
  );
}

export function Title({ children, onBack, back = "Fermer" }: { children: string; onBack?: () => void; back?: string }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header">
        {children}
      </Text>
      {onBack && (
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button">
          <Text style={styles.back}>{back}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Ouvre le téléphone ou les messages ; `onError` reçoit la consigne à suivre à la main. */
export function openEmergency(kind: "17" | "114", onError: (text: string) => void) {
  Linking.openURL(kind === "17" ? "tel:17" : "sms:114").catch(() =>
    onError(kind === "17" ? "Impossible de lancer l'appel. Compose le 17." : "Impossible d'ouvrir les messages. Écris un SMS au 114."),
  );
}

export const text = StyleSheet.create({
  sub: { fontSize: 16, lineHeight: 22, color: colors.muted },
  small: { fontSize: 14, lineHeight: 19, color: colors.muted },
  body: { fontSize: 16, lineHeight: 23, color: colors.text },
  label: { fontSize: 15, fontWeight: "600", color: colors.text },
  error: { fontSize: 15, color: colors.danger, textAlign: "center" },
  center: { textAlign: "center" },
});

export const page = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 18, gap: 16, flexGrow: 1 },
  input: { backgroundColor: colors.surface, borderRadius: radius.button, padding: 14, fontSize: 17, color: colors.text },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: "hidden" },
  padded: { padding: 16, gap: 10 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 60 },
  row: { flexDirection: "row", alignItems: "center", gap: 13, paddingVertical: 11, paddingHorizontal: 15, minHeight: 58 },
  tile: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 17, color: colors.text },
  sub: { fontSize: 14, color: colors.muted, marginTop: 1 },
  pressed: { opacity: 0.6 },
  button: { minHeight: 52, borderRadius: radius.button, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 12 },
  buttonText: { fontSize: 17, fontWeight: "600", textAlign: "center" },
  note: { flexDirection: "row", gap: 10, backgroundColor: colors.surface, borderRadius: 14, padding: 13 },
  noteText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.text },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  title: { flexShrink: 1, fontSize: 32, fontWeight: "700", color: colors.text },
  back: { fontSize: 17, fontWeight: "600", color: colors.primary },
});
