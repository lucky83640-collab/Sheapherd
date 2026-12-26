import * as SecureStore from "expo-secure-store";

/** Le jeton du Gardien reste dans le trousseau du téléphone. */
const KEY = "sheapherd.gardien.jeton";

export const session = {
  load: () => SecureStore.getItemAsync(KEY),
  save: (token: string) => SecureStore.setItemAsync(KEY, token),
  clear: () => SecureStore.deleteItemAsync(KEY),
};
