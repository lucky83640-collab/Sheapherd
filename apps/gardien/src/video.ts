import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";

/**
 * Filme une preuve et renvoie son empreinte SHA-256, ou null si le Gardien annule.
 * La vidéo reste sur le téléphone : le serveur date l'empreinte, ce qui prouve ensuite
 * que le fichier existait à ce moment-là et n'a pas été modifié depuis.
 */
export async function recordProof(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error("Autorise la caméra dans les réglages du téléphone pour filmer");
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["videos"], videoMaxDuration: 60, quality: 0.5 });
  if (result.canceled) return null;
  const recorded = new File(result.assets[0].uri);
  // Le dossier temporaire peut être vidé par le système : on garde l'original avec les documents de l'app.
  const kept = new File(Paths.document, `preuve-${Date.now()}${recorded.extension}`);
  await recorded.copy(kept);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await kept.bytes());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
