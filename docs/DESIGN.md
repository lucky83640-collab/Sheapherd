# Style de l'app

Le style est assorti au logo (hache et bâton de berger) : fond crème, bois, acier et contours noirs.
La disposition reste celle de **Kamto**, l'autre app d'Antoine : iOS natif, centrée sur la carte.

| Rôle | Couleur |
| --- | --- |
| Fond, panneaux | crème `#FBF6EE` |
| Action principale, onglet actif, trajet recommandé | bois `#6B3420` |
| Boutons secondaires | acier `#DEDBD8` |
| Textes et contours (2 px) | noir du logo `#15100E` |
| Ma position | bleu `#1976D2`, pour ressortir sur la carte |
| SOS, Arrêter | rouge `#C62820` |

**Vigilance** (0 à 4) : vert `#34A853`, jaune `#FFCC00`, orange `#FF9500`, rouge-orange `#F0501E`,
rouge sombre `#AA101C`. La légende montre toujours les 5 niveaux. Ces couleurs ne servent qu'aux zones.

- **Carte plein écran**, sans barre en haut.
- **« Où aller ? »** : panneau crème en haut, avec une pastille de la couleur du niveau de vigilance du
  lieu où l'on est. Recherche d'adresses via le géocodage de l'IGN (Base Adresse Nationale).
- **Contrôles** en bas à droite : boutons carrés arrondis en acier ; le bouton de position est en bois.
- **Légende** en bas à gauche. Hors de Marseille, elle dit que la ville n'est pas encore couverte.
- **Trajets** : liste (durée, distance, % grandes rues, % éclairé la nuit), puis **Démarrer**.
- **Navigation** : bandeau en haut avec la distance, « X min restantes » et le bouton rouge **Arrêter** ;
  la carte suit la direction (cône bleu).
- **Alerte** façon notification iOS, avec le logo, quand on entre dans une zone de vigilance modérée ou
  plus (vibration à partir de « élevée »), et quand on en sort.
- **Démarrage** : le logo et le nom sur fond crème.
- **Logo** : hache et bâton de berger sur un même manche, fond crème `#FBF6EE`. Source :
  `apps/mobile/assets/logo/logo.svg` ; l'icône de l'app en est une version épaissie, lisible en petit.
- Barre d'onglets iOS avec icônes ; SOS toujours en rouge.
- **Widget « Ma zone »** (voir `docs/WIDGET.md`) : fond crème, brun foncé en mode sombre, mêmes couleurs de vigilance. Bouton
  dans les contrôles de la carte pour l'activer.

Code : `apps/mobile/src/theme.ts`, `components/Glass.tsx`, `components/MapControl.tsx`,
`components/SearchBar.tsx`, `components/RoutePanel.tsx`, `components/ZoneToast.tsx`.
