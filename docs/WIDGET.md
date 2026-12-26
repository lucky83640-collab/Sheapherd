# Widget iPhone « Ma zone »

Affiche le quartier où l'on est et son niveau de vigilance, sur l'écran d'accueil (petit, moyen) et
l'écran verrouillé (rectangle, rond, ligne). iOS 17 minimum pour le widget ; l'app reste en iOS 16.4.

## Fonctionnement

- **Sans serveur.** Les niveaux de Marseille sont embarqués (`apps/mobile/targets/widget/marseille-widget.json`, 60 Ko) :
  même calcul que la carte (chiffres officiels, type de lieu, éclairage), jour et nuit selon le soleil. Les signalements récents n'y sont pas : le widget peut donc
  différer de la carte là où au moins 3 personnes ont signalé.
- **Position lue par le widget** quand iOS l'autorise, c'est-à-dire surtout quand le widget a été vu récemment.
- **Mise à jour quand l'app est fermée** (option, désactivée au départ) : il faut l'accord dans l'app et l'autorisation
  « Toujours ». iOS réveille l'app en sortant d'un cercle de 150 m ou au changement d'antenne ; une position est relevée,
  puis le widget est relancé. Pas de GPS en continu, pas de `UIBackgroundModes`.
- **Jamais une ancienne zone comme actuelle** : l'heure de la position est affichée ; après 30 minutes, le niveau
  disparaît et le widget dit « Zone à actualiser ».
- iOS limite le nombre de mises à jour par jour et choisit le moment. Le widget n'est pas une alerte en temps réel.

## Vie privée

La position n'est pas envoyée. Avec l'option, seule la dernière position est gardée, dans le trousseau de
l'iPhone partagé avec le widget (`app.sheapherd.shared`), sans iCloud ; désactiver l'option ou retirer « Toujours »
l'efface. iOS garde le trousseau si on supprime l'app sans désactiver l'option : elle est alors effacée à la réinstallation.

## Code

| Fichier | Rôle |
|---|---|
| `apps/mobile/targets/widget/` | Widget SwiftUI, ajouté au projet Xcode par `@bacons/apple-targets` à chaque `expo prebuild` |
| `apps/mobile/modules/zone-widget/` | Module natif : suivi en arrière-plan et partage de la dernière position |
| `apps/mobile/src/components/WidgetSettings.tsx` | Page « Widget » des réglages : explications et accord |
| `apps/server/src/vigilance/widgetData.ts` | Prépare les données embarquées |

Après un changement de données ou de formule : `npm run export:widget -w @sheapherd/server` (un test échoue si on l'oublie).

Pour signer sur un iPhone, l'équipe Apple doit avoir l'identifiant `app.sheapherd.widget` ;
`xcodebuild -allowProvisioningUpdates` le crée. Pas d'App Group : la ligne de commande ne sait pas le créer. Le widget n'existe pas dans Expo Go.
