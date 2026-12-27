# Navigation sûre

L'app propose jusqu'à **trois itinéraires à pied** sur le vrai réseau de rues de toute la France, outre-mer compris (OpenStreetMap) :

| Profil | Coût d'un tronçon | Idée |
|---|---|---|
| Le plus rapide | longueur | trajet le plus court |
| Équilibré | longueur × (1 + 1,2 × risque) | petit détour pour éviter les passages exposés |
| Recommandé | longueur × (1 + 4 × risque) | privilégie nettement les rues éclairées (la nuit) et filmées |

Si deux profils donnent le même tracé, un seul est affiché.

## Risque d'un tronçon (`edgeRisk`, `packages/core/src/navigation.ts`)

- **Nuit, éclairage** (le facteur le plus fort) : de 0 (au moins 9 lampadaires pour 100 m, deux trottoirs compris) à +0,6 (moins
  de 1,5) ; +0,3 si la rue est éclairée sans que ses lampadaires soient comptés ; +0,7 si on ne le sait pas ; +1 sans éclairage.
  « Éclairée » demande une donnée : balise OSM `lit=yes`, ou des lampadaires (inventaire de la ville ou OSM) à moins de 30 m sur
  au moins 60 % du tronçon. À Marseille, où l'inventaire est complet, une rue sans lampadaire est dite non éclairée. Dans une
  commune qui éteint la nuit, « éclairée » redevient « inconnu ». En plein jour, l'éclairage ne compte pas ;
- **Vigilance** de la cellule H3 traversée (jour ou nuit) : +0,2 par niveau, ou +0,3 sans données officielles
  (l'endroit n'est présenté ni comme sûr, ni comme risqué) ;
- **Caméras** de voie publique OSM (`man_made=surveillance` + `surveillance=public`, hors lecteurs de plaques) à moins de 30 m :
  +0,36 sans caméra connue, 0,12 de moins par caméra, 3 au plus. L'inventaire OSM est incomplet ;
- **Type de rue**, faute de comptages de passants (boulevard 0,8, rue piétonne 0,9, rue résidentielle 0,5, escalier 0,25,
  sentier 0,15…) : jusqu'à +0,15 seulement, pour ne pas renvoyer tout le monde sur les grandes rues ;
- **Nuit, parc aux horaires inconnus** : +0,2 ;
- **Route rapide sans trottoir** (70 km/h ou plus) : +0,5, de jour comme de nuit, avec un avertissement dans l'app.

L'app demande un trajet de nuit dès 30 minutes avant le coucher du soleil : une partie de la marche se fera dans le noir.
Elle montre sur la carte les lampadaires (points jaunes) et les caméras connus à moins de 30 m du trajet choisi, et leur nombre.

Chaque itinéraire affiche des raisons concrètes (« 2 min de plus », « 92 % éclairé », « 60 % sur de grandes
rues ») et son **passage le plus exposé** (tronçon de 20 m ou plus au risque le plus élevé), en pointillés
orange sur la carte. Jamais d'étiquette de quartier.

Calcul : A* avec tas binaire, voir [les temps mesurés](VERIFICATION-TRAJETS.md).

## Données

Deux fichiers, produits par `apps/server/scripts/import-rues.mjs` : `rues.bin` (tuiles de 0,05°, environ 4 × 5,5 km,
compressées) et `rues.json` (index). Le serveur ne lit que les tuiles autour du trajet demandé et en garde au plus
1,5 million de tronçons en mémoire (`RUES_MAX_TRONCONS`).

- **Toute la France** : 21,4 millions de tronçons, 343 Mo, trop gros pour le dépôt. Mémoire du serveur : environ 500 Mo
  (330 Mo avec `RUES_MAX_TRONCONS=500000`, un peu plus lent) ; prévoir 1 Go. À poser sur le serveur, puis `RUES_DIR=/chemin/du/dossier`.
- **Marseille seulement** : `apps/server/data/rues/`, dans le dépôt, utilisé si `RUES_DIR` n'est pas défini (tests, développement).

### Ce qu'un piéton peut emprunter

Écartés à l'import : autoroutes et voies express (sauf trottoir ou `foot=yes`), `foot=no`, accès privé, réservé aux clients
ou aux résidents, allées de maison (`service=driveway`, sauf celles qui portent un nom de rue), pistes cyclables où les piétons ne sont pas admis, tunnels
routiers de plus de 150 m sans trottoir, sentiers de haute montagne, chemins à l'intérieur d'une école, d'une prison ou d'un terrain
militaire, et tout passage par une barrière fermée ou privée. Les petits réseaux isolés (cour fermée) sont retirés, les îles
gardées.

Fermés la nuit : cimetières, parcs et passages dont les horaires ne sont pas « 24/7 ». C'est prudent : un parc ouvert
jusqu'à 22 h est évité dès la tombée de la nuit.

### Refaire les fichiers

**Lampadaires** : ceux d'OpenStreetMap (815 000), plus 223 000 des inventaires publics (Licence Ouverte) de Marseille,
du SIGERLy (métropole de Lyon hors Lyon), d'Antibes, du Syane (Haute-Savoie) et du SDE18 (Cher). Un même lampadaire présent dans
les deux n'est compté qu'une fois. L'inventaire de Marseille date de 2023.

Avec [osmium-tool](https://osmcode.org/osmium-tool/), à partir des extraits Geofabrik (France et outre-mer) ou de la
planète OSM (copie officielle : `s3://osm-planet-eu-central-1`) :

```
osmium tags-filter france.osm.pbf w/highway wr/leisure=park,garden wr/landuse=cemetery,military \
  wr/amenity=grave_yard,school,kindergarten,prison,college n/highway=street_lamp n/man_made=surveillance n/barrier -o f.pbf
osmium add-locations-to-ways f.pbf -o rues.osm.pbf
node --max-old-space-size=12000 apps/server/scripts/import-rues.mjs --out dossier --date 2026-12-21 rues.osm.pbf
# Ajouter --lampadaires lampadaires.csv aux deux commandes ; ce fichier se fait avec scripts/france/eclairage.py.
# Marseille seulement, pour le dépôt :
node apps/server/scripts/import-rues.mjs --out apps/server/data/rues --date 2026-12-21 --zone Marseille \
  --bbox 43.16,5.22,43.40,5.55 rues.osm.pbf
```

**Licence** : © les contributeurs d'OpenStreetMap, ODbL. L'attribution est affichée sous les itinéraires.
Les signalements Sheapherd ne sont jamais fusionnés dans ces fichiers (voir le rapport de recherche :
risque de partage à l'identique).

## Indications de rue (`packages/core/src/guidance.ts`)

Chaque itinéraire contient ses étapes (`steps`) : « Tourne à droite rue Paradis », « Continue tout droit place de Rome »…

- Les tronçons d'une même rue sont regroupés ; rien n'est annoncé tant que l'on reste tout droit dans la même rue.
- Les petits raccords sont absorbés : voie sans nom de moins de 30 m (passage piéton, bout de trottoir) ou rue
  traversée sur moins de 12 m.
- L'angle se mesure sur 18 m de part et d'autre du carrefour : tout droit sous 30°, léger sous 55°, franc au-delà de 125°.
- Une voie sans nom (95 % des `footway` à Marseille) est située par la rue suivante : « Tourne à gauche vers rue d'Isoard ».

Le trajet part du point de la rue le plus proche (`nearestEdge`), et non du carrefour voisin : sinon un recalcul
au milieu d'une rue ferait revenir en arrière.

## API

`GET /itineraires?from=lat,lng&to=lat,lng&night=true|false` → `{ night, attribution, routes: [...] }`, avec pour chaque trajet
`lampPositions` et `cameraPositions` (à moins de 30 m).
Quand aucun trajet n'est proposé, `error` contient une phrase à afficher et `code` la raison : `depart_hors_zone` ou
`arrivee_hors_zone` (aucune rue connue à moins de 300 m), `trop_loin` (plus de 20 km), `aucun_trajet` (île, passage fermé).

La zone chargée est élargie tant que le trajet le plus rapide pourrait être plus court en passant dehors : le résultat est donc
bien le plus court du réseau, jusqu'à 12 km de part et d'autre.

## Dans l'app

Recherche d'adresse (« Où aller ? ») ou appui long sur la carte pour choisir la destination ; le départ est ta position (ou le centre de la carte
si la localisation est coupée). Touche une carte ou un tracé gris pour changer d'itinéraire.

### Pendant la navigation (`apps/mobile/src/navigation/`)

- **Bandeau** : flèche, distance jusqu'à la prochaine indication, rue à prendre, distance et temps restants.
- **Écart** : trajet quitté après 3 positions GPS sur au moins 4 s à plus de 30 m du tracé (davantage si le GPS est
  imprécis ; une position à plus de 50 m près est ignorée).
- **Recalcul** : depuis la position actuelle, avec le **profil choisi au départ**. Si ce profil partage son tracé avec un
  autre, on garde le plus sûr des deux. Une alerte annonce le nouveau trajet.
- **Serveur injoignable** (pas de réseau, panne, ou pas de réponse en 10 s) : le bandeau le dit et le trajet reste affiché.
  Hors du trajet, nouvel essai après 5, 10, 20 puis toutes les 30 s.
- La position n'est envoyée au serveur qu'au départ et lors d'un recalcul ; il ne l'enregistre pas.

## Limites et suite

- La fréquentation est une estimation par type de rue : à remplacer par la densité de commerces ouverts
  selon l'heure (SIRENE, OSM `opening_hours`) puis par l'usage réel de l'app.
- Pas de guidage vocal. L'écran doit rester allumé : la position n'est suivie que quand l'app est ouverte.
- Le mode jour ou nuit du recalcul est celui affiché dans l'app ; il ne change pas tout seul à la tombée de la nuit.
