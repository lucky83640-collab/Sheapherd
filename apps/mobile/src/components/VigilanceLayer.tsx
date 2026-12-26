import { memo, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Marker, Polygon } from "react-native-maps";
import type { VigilanceCell, ViewKind } from "../api";
import { colors, noDataFill, vigilanceFill, vigilanceSolid } from "../theme";
import { VIEW_STYLE, fade, type MapLabel } from "../zones";

interface Props {
  kind: ViewKind;
  cells: VigilanceCell[];
  labels: MapLabel[];
  selectedId: string | null;
  onSelect: (cell: VigilanceCell) => void;
  onLabelPress: (label: MapLabel) => void;
}

/** Zones et noms sur la carte. Mémorisé : une nouvelle position GPS ne redessine pas des centaines de formes. */
export const VigilanceLayer = memo(function VigilanceLayer({ kind, cells, labels, selectedId, onSelect, onLabelPress }: Props) {
  return (
    <>
      {cells.map((c) => (
        <Zone key={c.h3} cell={c} kind={kind} selected={c.h3 === selectedId} onSelect={onSelect} />
      ))}
      {labels.map((l) => (
        <Label key={`${l.key}-${l.level}`} label={l} onPress={onLabelPress} />
      ))}
    </>
  );
});

const Zone = memo(function Zone({
  cell,
  kind,
  selected,
  onSelect,
}: {
  cell: VigilanceCell;
  kind: ViewKind;
  selected: boolean;
  onSelect: (cell: VigilanceCell) => void;
}) {
  const style = VIEW_STYLE[kind];
  const coordinates = useMemo(() => cell.polygon.map((p) => ({ latitude: p.lat, longitude: p.lng })), [cell.polygon]);
  return (
    <Polygon
      coordinates={coordinates}
      fillColor={fade(cell.level === null ? noDataFill : vigilanceFill[cell.level], style.opacity)}
      strokeColor={selected ? colors.text : style.stroke}
      strokeWidth={selected ? 2 : style.strokeWidth}
      tappable
      onPress={() => onSelect(cell)}
    />
  );
});

const Label = memo(function Label({ label, onPress }: { label: MapLabel; onPress: (label: MapLabel) => void }) {
  // La vue du marqueur n'est suivie que le temps de se dessiner : la suivre en continu ralentit la carte.
  const [drawing, setDrawing] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setDrawing(false), 500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Marker
      coordinate={{ latitude: label.position.lat, longitude: label.position.lng }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={drawing}
      onPress={() => onPress(label)}
      zIndex={label.level === null ? 1 : 2}
    >
      {label.level === null ? (
        <Text style={styles.name}>{label.text}</Text>
      ) : (
        <View style={styles.city} accessibilityLabel={`${label.text} : a des zones de vigilance ${label.level === 4 ? "très élevée" : "élevée"}`}>
          <View style={[styles.dot, { backgroundColor: vigilanceSolid[label.level] }]} />
          <Text style={styles.cityText}>{label.text}</Text>
        </View>
      )}
    </Marker>
  );
});

const styles = StyleSheet.create({
  name: { fontSize: 11, fontWeight: "600", color: "rgba(0,0,0,0.6)", paddingHorizontal: 2 },
  city: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.9)",
  },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  cityText: { fontSize: 12, fontWeight: "600", color: colors.text },
});
