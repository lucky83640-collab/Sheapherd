# Style de l'app

Sheapherd reprend le style de **Kamto**, l'autre app d'Antoine : un look iOS natif, centré sur la carte.

- **Carte plein écran**, sans barre en haut.
- **« Où aller ? »** : carte claire « verre dépoli » en haut, avec une pastille de la couleur du niveau de
  vigilance du lieu où l'on est. Recherche d'adresses via le géocodage de l'IGN (Base Adresse Nationale).
- **Contrôles** en bas à droite : boutons carrés arrondis gris clair, icônes bleu système (#007AFF) ;
  le bouton de position est bleu plein.
- **Légende** en bas à gauche : Ma position (#1976D2), niveau ici, les 5 niveaux de vigilance, trajet choisi.
  Zones calmes en vert léger ; « très élevée » en rouge sombre pour la distinguer de « élevée ».
  Hors de Marseille, elle dit que la ville n'est pas encore couverte.
- **Trajets** : liste (durée, distance, % grandes rues, % éclairé la nuit), puis **Démarrer**.
- **Navigation** : bandeau en haut avec une flèche dans un carré bleu, « Dans 80 m », la rue à prendre, puis
  « 1,2 km · 15 min restantes » et le bouton rouge **Arrêter**. Carré orange si l'on quitte le trajet ou si le
  serveur est injoignable. Les alertes s'affichent sous le bandeau, sans le cacher ;
  la carte suit la direction (cône bleu).
- **Alerte** façon notification iOS, avec l'icône de l'app, quand on entre dans une zone de vigilance modérée ou plus
  (vibration à partir de « élevée »), et quand on en sort.
- **Démarrage** : écran gris systemGray (#8E8E93), icône de l'app (logo sur fond crème) et nom en capitales blanches.
- **Un seul écran**, comme Kamto : pas d'onglets. Un bouton rond rouge **SOS** reste toujours visible sur la carte.
- **Espace SOS** (panneau iOS) : d'abord les appels (17, 112, SMS au 114), puis la description de l'abonnement,
  puis un lien discret « Signaler un incident ici ». Les appels ne dépendent jamais du serveur ni de l'abonnement.
- **Logo** : hache et bâton de berger sur un même manche, fond crème `#FBF6EE`. Source :
  `apps/mobile/assets/logo/logo.svg` ; l'icône de l'app en est une version épaissie, lisible en petit.
- **Widget « Ma zone »** (voir `docs/WIDGET.md`) : fond système iOS (clair ou sombre), logo, couleurs de vigilance. Il s'active
  dans les réglages.
- **Réglages**, sur le modèle de Kamto : engrenage sous les boutons de la carte, feuille iOS avec « Terminé ». Carte,
  alertes (niveau, vibration), widget, position, sources, version. Seulement des réglages qui ont un effet. Pas de choix
  jour/nuit (l'app décide), et l'abonnement reste dans l'espace SOS. Gardés dans UserDefaults sur iPhone ; sur Android,
  ils durent jusqu'à la fermeture de l'app.

Code : `apps/mobile/src/theme.ts`, `components/Glass.tsx`, `components/MapControl.tsx`,
`components/SearchBar.tsx`, `components/RoutePanel.tsx`, `components/NavBanner.tsx`, `components/ZoneToast.tsx`,
`components/SosSheet.tsx`, `components/ReportForm.tsx`, `settings/SettingsSheet.tsx`.
