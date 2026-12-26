# Niveaux de vigilance (grille H3)

La carte affiche des **niveaux de vigilance** sur une grille hexagonale H3, partout en France, outre-mer compris.
De près, chaque cellule fait environ 0,1 km² (résolution 9, ~170 m de côté). Quand on dézoome, les cellules
s'élargissent jusqu'à couvrir le pays entier.

## Ce que disent les chiffres officiels, et leur limite

La police et la gendarmerie (SSMSI) publient leurs chiffres **par commune**, et par arrondissement à Paris, Lyon et
Marseille. Rien de plus fin n'existe en données ouvertes. Dans une commune, les différences entre cellules viennent donc
**du type de lieu**, pas de faits localisés. C'est une estimation.

Une commune a un niveau si au moins 2 des 3 indicateurs sont publiés pour elle. Sinon elle apparaît en gris,
« Pas de données » : le SSMSI ne publie un indicateur que s'il y a plus de 5 faits par an trois années de suite, ou aucun.
Cela touche environ 10 400 petites communes sur 34 900, soit 18 % des établissements du pays.

## Calcul

```
Vigilance(cellule) = Prior_commune × Lieu / Lieu_moyen_commune × Nuit × Éclairage × θ_signalements
```

| Facteur | Source | Effet | Code |
|---|---|---|---|
| Prior de la commune ou de l'arrondissement | SSMSI 2023-2025 | √indice, borné entre ×0,7 et ×1,6 (indice 1 = moyenne nationale par habitant) | `priorEffect` |
| Commerces | Sirene : commerces, restaurants, bars, hôtels de la cellule | ≥ 60 : ×1,35 ; ≥ 25 : ×1,2 ; < 8 : ×0,9 le jour, ×1 la nuit | `placeEffect` |
| Pôle de transport | Arrêts de transport en France | au moins 7 arrêts, ou une gare et 3 arrêts : ×1,15 | `isHub` |
| Bars (nuit seulement) | Sirene | au moins 4 bars : ×1,2 | `placeEffect` |
| Nuit | hypothèse | ×1,1 partout | `NIGHT_EFFECT` |
| Éclairage (nuit seulement) | Marseille : inventaire 2023. Ailleurs : extinction nocturne de la commune vue par satellite (Cerema) | Marseille : ≥ 30 lampadaires ×0,92, < 10 ×1,2. Ailleurs : commune éteinte ×1,1 | `lightingEffect` |
| Signalements | Utilisateurs Sheapherd | ×1 tant que moins de 3 personnes distinctes, puis lissage borné entre ×0,8 et ×2,5 | `reportsEffect` |

Seuils : < 1 habituelle · ≥ 1 légère · ≥ 1,3 modérée · ≥ 1,7 élevée · ≥ 2,2 très élevée. Une valeur de 1 est la moyenne
nationale de jour : un lieu ordinaire reste ainsi dans les deux premiers niveaux, même la nuit.

**Les poids sont des hypothèses**, à calibrer avec les signalements réels. Seul le prior vient d'une mesure.

Points de méthode :
- *Lieu moyen de la commune* : le chiffre officiel est déjà une moyenne de la commune, centre compris. On le répartit
  entre les cellules au lieu de le multiplier, sinon le centre serait compté deux fois. La moyenne est pondérée par
  le nombre d'établissements.
- *Indice* : pour chaque indicateur, (faits + 5) / (faits attendus au taux national + 5), puis moyenne géométrique.
  Le + 5 rapproche les petites communes de la moyenne au lieu de réagir à quelques faits.
- À lieu égal, **la nuit n'est jamais plus basse que le jour** (testé).
- Limite connue : les taux sont rapportés aux habitants, ce qui gonfle les centres et les stations touristiques, où
  passent beaucoup de visiteurs. Le plafond de ×1,6 limite cet effet.

### Changements par rapport à la première version (Marseille seule)

- L'indice est comparé à la moyenne **nationale**, plus à la médiane des arrondissements de Marseille.
- Le jour comme la nuit, les cellules d'un même arrondissement n'ont plus toutes la même note.
- Les seuils sont un peu relevés, pour que « élevée » et « très élevée » restent réservés aux lieux qui sortent du lot.
- Une rue bien éclairée ne fait plus passer la nuit sous le jour.

## Jour ou nuit

L'app choisit seule, sans bouton : c'est la nuit entre le coucher et le lever du soleil, calculés sur le téléphone
(`apps/mobile/src/sun.ts`) à l'endroit regardé pour les zones, au point de départ pour les trajets. Elle vérifie chaque
minute et au retour au premier plan.

## Règles

- aucune donnée sociale (QPV, revenus, origine) n'entre dans le calcul ;
- chaque cellule affiche ses facteurs et ses sources ;
- le libellé parle d'un lieu à un moment, jamais des personnes qui y vivent.

## Données

`apps/server/data/france/` (environ 7 Mo), toutes sous Licence Ouverte 2.0 :
- `<département>.json.gz` : communes (indice, éclairage, contour IGN simplifié) et activité par cellule. Lu à la demande,
  12 départements au plus en mémoire ;
- `index.json` : rectangle de chaque département ;
- `apercu.json.gz` : niveaux précalculés des vues larges (résolutions 4 à 7), sans les signalements.

À Paris et Lyon, l'arrondissement d'une cellule est celui de la majorité des adresses Sirene qu'elle contient. À Marseille,
il vient des contours des 111 quartiers (`marseille-quartiers.json`), qui donnent aussi le nom du quartier.

Mise à jour (fichiers à télécharger : voir l'en-tête du script ; environ 3 Go, 1 minute de calcul) :

```
python3 apps/server/scripts/france/construire.py <dossier>
npm run build -w @sheapherd/core
npx tsx apps/server/scripts/france/apercu.ts
```

Après un changement de formule, relancer seulement les deux dernières commandes.

Pour affiner une ville : importer son inventaire de lampadaires s'il est publié en Licence Ouverte (Brest, Mulhouse,
Haute-Savoie…). Celui de Paris est sous ODbL, à garder séparé.

## API

`GET /vigilance?south=&west=&north=&east=&night=true|false` renvoie les cellules dont le centre est dans le rectangle,
avec `level` (`null` = pas de données), `label`, `factors`, `polygon`, la `resolution` choisie et les `sources`.
En dessous de la résolution 9, une cellule est la moyenne de son secteur, pondérée par l'activité.
