import { networkInterfaces } from "node:os";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4000);
createApp().listen(port, () => {
  console.log(`Sheapherd API sur http://localhost:${port}`);
  // Adresses joignables depuis un téléphone sur le même Wi-Fi.
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal) console.log(`  depuis le téléphone : http://${a.address}:${port}`);
    }
  }
});
