import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { LatLng } from "../api";
import { searchPlaces, type Place } from "../geocoding";
import { colors, radius } from "../theme";
import { Glass } from "./Glass";

/** Carte « Où aller ? » flottante en haut de la carte, avec suggestions d'adresses. */
export function SearchBar({
  near,
  destinationLabel,
  onPick,
  onClear,
  dotColor,
}: {
  /** Pastille à gauche : couleur du niveau de vigilance du lieu où l'on est. */
  dotColor: string;
  near?: LatLng;
  destinationLabel: string | null;
  onPick: (place: Place) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  // Suggestions pendant la frappe (attend 300 ms après la dernière touche).
  useEffect(() => {
    if (!focused || query.trim().length < 3) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true);
      searchPlaces(query, near, ctrl.signal)
        .then((r) => {
          setResults(r);
          setError(null);
        })
        .catch((e: Error) => e.name !== "AbortError" && setError(e.message))
        .finally(() => setBusy(false));
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // `near` change à chaque position : on ne relance pas la recherche pour autant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, focused]);

  const pick = (p: Place) => {
    input.current?.blur();
    setQuery("");
    setResults([]);
    onPick(p);
  };

  return (
    <View style={styles.wrap}>
      <Glass>
      <View style={styles.bar}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        {destinationLabel && !focused ? (
          <Pressable style={styles.flex} onPress={() => input.current?.focus()} accessibilityRole="button">
            <Text style={styles.destination} numberOfLines={1}>
              {destinationLabel}
            </Text>
          </Pressable>
        ) : null}
        <TextInput
          ref={input}
          style={[styles.input, destinationLabel && !focused ? styles.hidden : null]}
          placeholder="Où aller ?"
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="search"
          onSubmitEditing={() => results[0] && pick(results[0])}
          autoCorrect={false}
          accessibilityLabel="Rechercher une destination"
        />
        {busy && <ActivityIndicator size="small" color={colors.primary} />}
        {(destinationLabel || query) && (
          <Pressable
            onPress={() => {
              setQuery("");
              onClear();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Effacer"
          >
            <Ionicons name="close-circle" size={20} color={colors.muted} />
          </Pressable>
        )}
      </View>
      </Glass>
      {focused && (results.length > 0 || error) && (
        <Glass>
        <View style={styles.results}>
          {error && <Text style={styles.error}>{error}</Text>}
          {results.map((r) => (
            <Pressable key={r.id + r.label} style={styles.result} onPress={() => pick(r)} accessibilityRole="button">
              <Ionicons name="location-outline" size={18} color={colors.primary} />
              <View style={styles.flex}>
                <Text style={styles.resultLabel} numberOfLines={1}>
                  {r.label}
                </Text>
                {r.context ? (
                  <Text style={styles.resultContext} numberOfLines={1}>
                    {r.context}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
        </Glass>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, height: 52 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: colors.ink },
  flex: { flex: 1 },
  input: { flex: 1, fontSize: 17, color: colors.text, height: "100%" },
  hidden: { position: "absolute", opacity: 0, width: 0 },
  destination: { fontSize: 17, color: colors.text, fontWeight: "600" },
  results: { paddingVertical: 6, borderRadius: radius.card },
  result: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  resultLabel: { color: colors.text, fontSize: 15 },
  resultContext: { color: colors.muted, fontSize: 12 },
  error: { color: colors.danger, paddingHorizontal: 14, paddingVertical: 8 },
});
