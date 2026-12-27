# Le nom de l'app

**Berger** quand le téléphone est en français, **Shepherd** dans toutes les autres langues.

iOS et Android choisissent le nom sous l'icône d'après la **langue** du téléphone, pas d'après le pays : un téléphone en
français au Québec affiche Berger, un téléphone en anglais à Paris affiche Shepherd. L'app et le widget suivent la même
règle, y compris l'ordre des langues préférées.

| Où | Fichier |
| --- | --- |
| Nom sous l'icône et demandes d'autorisation | `apps/mobile/locales/fr.json` et `en.json` ; `app.json` pour les autres langues |
| Écrans | `APP_NAME` dans `apps/mobile/src/appName.ts`, jamais le nom en dur |
| Widget iPhone | `appName` dans `ZoneWidget.swift`, et `targets/widget/{fr,en}.lproj` |

Seul le nom change : les textes restent en français partout. Les identifiants techniques (`app.sheapherd`, etc.) ne
changent pas. Un changement de `locales/` ou de `app.json` demande `npx expo prebuild --clean` puis une réinstallation.
