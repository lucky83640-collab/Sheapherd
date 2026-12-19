import { StyleSheet, View } from "react-native";
import { Circle, Marker } from "react-native-maps";
import type { UserPosition } from "../location/useUserLocation";
import { colors } from "../theme";

/**
 * Point bleu de l'utilisateur : cercle de précision + flèche de direction.
 * Le marqueur est « plat » : il tourne avec le cap et reste juste quand la carte pivote.
 */
export function UserLocationMarker({ position }: { position: UserPosition }) {
  const coordinate = { latitude: position.lat, longitude: position.lng };
  const hasHeading = position.heading != null;

  return (
    <>
      {position.accuracy != null && position.accuracy > 8 && (
        <Circle
          center={coordinate}
          radius={position.accuracy}
          fillColor="rgba(25, 118, 210, 0.12)"
          strokeColor="rgba(25, 118, 210, 0.35)"
          strokeWidth={1}
          zIndex={1}
        />
      )}
      <Marker
        coordinate={coordinate}
        anchor={{ x: 0.5, y: 0.5 }}
        flat
        rotation={position.heading ?? 0}
        tracksViewChanges={false}
        zIndex={10}
        accessibilityLabel="Ma position"
      >
        <View style={styles.box}>
          {hasHeading && <View style={styles.cone} />}
          <View style={styles.halo}>
            <View style={styles.dot} />
          </View>
        </View>
      </Marker>
    </>
  );
}

const SIZE = 56;

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" },
  // Triangle qui pointe vers le haut (nord du marqueur), tourné par `rotation`.
  cone: {
    position: "absolute",
    top: 0,
    width: 0,
    height: 0,
    borderLeftWidth: 14,
    borderRightWidth: 14,
    borderBottomWidth: 26,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: "rgba(25, 118, 210, 0.45)",
  },
  halo: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  dot: { width: 15, height: 15, borderRadius: 7.5, backgroundColor: colors.walker },
});
