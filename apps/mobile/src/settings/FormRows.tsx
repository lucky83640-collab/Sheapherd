import { Ionicons } from "@expo/vector-icons";
import { Children, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { colors, radius } from "../theme";

/** Groupe de réglages façon formulaire iOS : titre gris, lignes blanches séparées, note en dessous. */
export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View>
      {title && (
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </Text>
      )}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 && <View style={styles.separator} />}
            {row}
          </View>
        ))}
      </View>
      {footer && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

export function ToggleRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
}

/** Ligne d'information, ou lien si `onPress` est donné : chevron vers une page de l'app, flèche vers l'extérieur. */
export function LinkRow({
  label,
  value,
  external,
  onPress,
}: {
  label: string;
  value?: string;
  external?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      <Text style={styles.label}>{label}</Text>
      {value && <Text style={styles.value}>{value}</Text>}
      {onPress && <Ionicons name={external ? "open-outline" : "chevron-forward"} size={18} color={colors.muted} />}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole={external ? "link" : "button"}
      accessibilityLabel={value ? `${label} : ${value}` : label}
    >
      {content}
    </Pressable>
  );
}

/** Choix côte à côte, comme la distance d'alerte de Kamto. */
export function SegmentedRow<T extends number | string>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segmentedRow}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.track} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {choices.map((c) => {
          const selected = c.value === value;
          return (
            <Pressable
              key={c.value}
              style={[styles.segment, selected && styles.segmentSelected]}
              onPress={() => onChange(c.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]} numberOfLines={1}>
                {c.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 15, fontWeight: "600", color: colors.muted, marginLeft: 16, marginBottom: 7 },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: "hidden" },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 16 },
  footer: { fontSize: 13, lineHeight: 18, color: colors.muted, marginHorizontal: 16, marginTop: 7 },
  row: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  pressed: { backgroundColor: colors.surfaceMuted },
  label: { flex: 1, fontSize: 17, color: colors.text },
  value: { flexShrink: 1, fontSize: 17, color: colors.muted, textAlign: "right" },
  segmentedRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 10 },
  track: { flexDirection: "row", backgroundColor: "rgba(118, 118, 128, 0.12)", borderRadius: 9, padding: 2 },
  segment: { flex: 1, minHeight: 32, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  segmentSelected: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segmentText: { fontSize: 14, color: colors.text },
  segmentTextSelected: { fontWeight: "600" },
});
