import { networkInterfaces } from "node:os";
import { createApp } from "./app.js";
import { ExpoPushSender } from "./guardians/push.js";
import { GuardianService } from "./guardians/service.js";
import { SqliteStorage } from "./guardians/storage.js";
import { Store } from "./store.js";

const port = Number(process.env.PORT ?? 4000);
const demo = process.env.SHEAPHERD_DEMO === "1";
if (demo) console.log("Mode démonstration : identités validées d'office, alertes fictives.");
const accessCode = process.env.SHEAPHERD_TEST_CODE?.trim() || undefined;
const wantsAlerts = process.env.SHEAPHERD_TEST_ALERTS === "1";
// Fermé par défaut : sans code, n'importe qui pourrait envoyer de fausses alertes.
const testAlerts = wantsAlerts && accessCode !== undefined && accessCode.length >= 12;
if (wantsAlerts && !testAlerts) console.error("Alertes fermées : SHEAPHERD_TEST_CODE doit contenir au moins 12 caractères.");
if (testAlerts) console.log("Alertes aux Gardiens ouvertes, pour des essais.");

const { SHEAPHERD_DATA_FILE: dataFile, SHEAPHERD_DATA_KEY: dataKey, SHEAPHERD_PUSH, EXPO_ACCESS_TOKEN } = process.env;
if (!dataFile) console.log("Entraide en mémoire : inscriptions et alertes s'effacent à l'arrêt (voir SHEAPHERD_DATA_FILE).");
const store = new Store();
const guardians = new GuardianService({
  demo,
  testAlerts,
  accessCode,
  activeSubscribers: () => store.activeSubscribers,
  storage: dataFile ? new SqliteStorage(dataFile, dataKey ?? "") : undefined,
  push: SHEAPHERD_PUSH === "expo" ? new ExpoPushSender(EXPO_ACCESS_TOKEN || undefined) : undefined,
});

// Fait avancer les alertes même quand aucune app n'interroge le serveur : c'est ce qui prévient les Gardiens.
setInterval(() => {
  try {
    guardians.tick();
    guardians.flush();
  } catch (error) {
    console.error("Entraide :", error);
  }
  guardians.sendPushes().catch((error) => console.error("Notifications :", error));
}, 2_000).unref();

createApp(store, { guardians, moderationToken: process.env.SHEAPHERD_MODERATION_TOKEN || undefined }).listen(port, () => {
  console.log(`Shepherd API sur http://localhost:${port}`);
  // Adresses joignables depuis un téléphone sur le même Wi-Fi.
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal) console.log(`  depuis le téléphone : http://${a.address}:${port}`);
    }
  }
});
