# Navigation sûre

L'app propose jusqu'à **trois itinéraires à pied** sur le vrai réseau de rues de Marseille (OpenStreetMap) :

| Profil | Coût d'un tronçon | Idée |
|---|---|---|
| Le plus rapide | longueur | trajet le plus court |
| Équilibré | longueur × (1 + 0,8 × risque) | petit détour pour éviter les passages exposés |
| Recommandé | longueur × (1 + 2,5 × risque) | privilégie nettement les rues éclairées, fréquentées et filmées |

Si deux profils donnent le même tracé, un seul est affiché.

## Risque d'un tronçon (`edgeRisk`, `packages/core/src/navigation.ts`)

- **Vigilance** de la cellule H3 traversée (jour ou nuit) : +0,2 par niveau ;
- **Nuit, rue non éclairée** : +0,6. Éclairée = balise OSM `lit=yes`, sinon au moins 10 lampadaires
  de la Ville dans la cellule ;
- **Fréquentation** estimée d'après le type de voie (boulevard 0,8, rue piétonne 0,9, rue résidentielle 0,5,
  escalier 0,25, sentier 0,15…) : jusqu'à +0,4 pour une voie déserte ;
- **Caméras** de voie publique OSM (`man_made=surveillance` + `surveillance=public`, hors lecteurs de plaques) à moins de 30 m : −0,03 par caméra, 3 au plus. Effet faible,
  comme dans la littérature ; l'inventaire OSM est incomplet.

Chaque itinéraire affiche des raisons concrètes (« 2 min de plus », « 92 % éclairé », « 60 % sur de grandes
rues ») et son **passage le plus exposé** (tronçon de 20 m ou plus au risque le plus élevé), en pointillés
orange sur la carte. Jamais d'étiquette de quartier.

Calcul : A* avec tas binaire, quelques millisecondes pour un trajet dans Marseille.

## Données

`apps/server/data/marseille-rues.json.gz`, produit par `apps/server/scripts/import-osm.mjs` à partir
d'extraits Overpass (voies piétonnes et routes urbaines, hors autoroutes et voies privées, plus les caméras) :

```
[out:json][timeout:120];
(way(S,W,N,E)["highway"~"^(primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|pedestrian|footway|path|steps|service|track|cycleway)$"]
  ["access"!~"^(private|no)$"]["foot"!~"^(no|private)$"];);
out body geom qt;
node(S,W,N,E)["man_made"="surveillance"];
out qt;
```

Le serveur public Overpass est souvent saturé : découper Marseille en tuiles (4 × 4, puis 2 × 2 si besoin),
puis `node apps/server/scripts/import-osm.mjs tuiles/*.json`. Seuls les tronçons qui touchent les 111
quartiers de Marseille sont gardés.

**Licence** : © les contributeurs d'OpenStreetMap, ODbL. L'attribution est affichée sous les itinéraires.
Les signalements Sheapherd ne sont jamais fusionnés dans ce fichier (voir le rapport de recherche :
risque de partage à l'identique).

## API

`GET /itineraires?from=lat,lng&to=lat,lng&night=true|false` → `{ night, attribution, routes: [...] }`.
Erreur 422 si le départ ou l'arrivée est à plus de 300 m d'une rue de Marseille.

## Dans l'app

Recherche d'adresse (« Où aller ? ») ou appui long sur la carte pour choisir la destination ; le départ est ta position (ou le centre de la carte
si la localisation est coupée). Touche une carte ou un tracé gris pour changer d'itinéraire.

## Limites et suite

- La fréquentation est une estimation par type de rue : à remplacer par la densité de commerces ouverts
  selon l'heure (SIRENE, OSM `opening_hours`) puis par l'usage réel de l'app.
- Navigation simple (distance et temps restants, arrivée à 25 m) : pas encore de guidage pas à pas ni de recalcul si l'on s'écarte du trajet.
