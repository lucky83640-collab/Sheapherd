# Style de l'app

Sheapherd reprend le style de **Kamto**, l'autre app d'Antoine : un look iOS natif, centré sur la carte.

- **Carte plein écran**, sans barre en haut.
- **« Où aller ? »** : carte claire « verre dépoli » en haut, avec une pastille de la couleur du niveau de
  vigilance du lieu où l'on est. Recherche d'adresses via le géocodage de l'IGN (Base Adresse Nationale).
- **Contrôles** en bas à droite : boutons carrés arrondis gris clair, icônes bleu système (#007AFF) ;
  le bouton de position est bleu plein.
- **Légende** en bas à gauche : Ma position (#1976D2), niveau ici, zones de vigilance, trajet choisi.
- **Trajets** : liste (durée, distance, % grandes rues, % éclairé la nuit), puis **Démarrer**.
- **Navigation** : bandeau en haut avec la distance, « X min restantes » et le bouton rouge **Arrêter** ;
  la carte suit la direction (cône bleu).
- **Alerte** façon notification iOS quand on entre dans une zone de vigilance modérée ou plus
  (vibration à partir de « élevée »), et quand on en sort.
- **Démarrage** : écran gris systemGray (#8E8E93), nom en capitales blanches.
- Barre d'onglets iOS avec icônes ; SOS toujours en rouge.

Code : `apps/mobile/src/theme.ts`, `components/Glass.tsx`, `components/MapControl.tsx`,
`components/SearchBar.tsx`, `components/RoutePanel.tsx`, `components/ZoneToast.tsx`.
