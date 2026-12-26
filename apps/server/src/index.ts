import { networkInterfaces } from "node:os";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4000);
const demo = process.env.SHEAPHERD_DEMO === "1";
if (demo) console.log("Mode démonstration : identités validées d'office, alertes fictives.");
const testAlerts = process.env.SHEAPHERD_TEST_ALERTS === "1";
if (testAlerts) console.log("Alertes aux Gardiens ouvertes, pour des essais.");
createApp(undefined, { demo, testAlerts, moderationToken: process.env.SHEAPHERD_MODERATION_TOKEN || undefined }).listen(port, () => {
  console.log(`Sheapherd API sur http://localhost:${port}`);
  // Adresses joignables depuis un téléphone sur le même Wi-Fi.
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal) console.log(`  depuis le téléphone : http://${a.address}:${port}`);
    }
  }
});
