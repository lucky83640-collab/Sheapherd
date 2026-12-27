// Tests des fonctions pures de l'app (sans React Native). Lancés depuis la racine : npm run test:gardien.
export default {
  // Évite de lire tsconfig.json, qui dépend d'Expo : ces tests tournent sans les paquets de l'app.
  esbuild: { tsconfigRaw: "{}" },
  test: { include: ["test/**/*.test.ts"] },
};
