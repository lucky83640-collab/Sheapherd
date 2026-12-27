import * as SecureStore from "expo-secure-store";

/**
 * Le jeton du Gardien reste dans le trousseau du téléphone. Il est lisible après le premier déverrouillage :
 * en arrière-plan, l'app envoie la position alors que le téléphone est verrouillé.
 */
const KEY = "sheapherd.gardien.jeton";
const OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const session = {
  load: () => SecureStore.getItemAsync(KEY),
  save: (token: string) => SecureStore.setItemAsync(KEY, token, OPTIONS),
  clear: () => SecureStore.deleteItemAsync(KEY),
};
