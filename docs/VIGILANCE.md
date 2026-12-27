# Niveaux de vigilance (grille H3)

Autres pays : [VIGILANCE-MONDE.md](VIGILANCE-MONDE.md).

La carte affiche des **niveaux de vigilance** sur une grille hexagonale H3, partout en France, outre-mer compris.
De près, chaque cellule fait environ 0,1 km² (résolution 9, ~170 m de côté). Quand on dézoome, le découpage change.

## Découpage selon le zoom

Le serveur choisit le découpage d'après la surface demandée (`VIEW_LIMITS`, `grid.ts`) : quelques centaines de formes au
plus à l'écran, sans trou entre elles.

| Hauteur d'écran, environ | Découpage | Couleur |
|---|---|---|
| moins de 7 km | cellules de 170 m | niveau de la cellule |
| 7 à 25 km | secteurs d'environ 1 km (H3 rés. 8) | moyenne, pondérée par l'activité |
| 25 à 100 km | communes, arrondissements à Paris, Lyon et Marseille | niveau courant |
| 100 à 400 km | intercommunalités | niveau courant |
| au-delà | départements | niveau courant |

**Pourquoi « niveau courant »** : chaque cellule habitée compte autant. Pondérée par l'activité, la moyenne serait tirée par
le centre des grandes villes, et 46 départements sur 103 passeraient en « modérée » ou plus la nuit : une carte alarmante
et fausse pour la campagne. À l'inverse, cette moyenne cacherait les secteurs élevés. Deux informations la complètent :
- **les villes signalées** (étiquette blanche, pastille rouge) : au moins 5 % de leur activité et 200 établissements en
  zone élevée ; les 12 premières de l'écran sont affichées, un toucher zoome dessus ;
- **la part de l'activité en zone élevée**, dans la fiche de chaque zone large.

Une zone large est « Pas de données » si la majorité de son activité est dans des communes sans chiffres. Les vues larges
(communes et au-delà) sont précalculées et ne tiennent pas compte des signalements ; les secteurs et les cellules, si.

L'alerte « tu entres dans une zone » se fonde toujours sur les cellules fines, jamais sur une vue large.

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
| Signalements | Utilisateurs Shepherd | ×1 tant que moins de 3 personnes distinctes, puis lissage borné entre ×0,8 et ×2,5 | `reportsEffect` |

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

`apps/server/data/france/` (environ 10 Mo), toutes sous Licence Ouverte 2.0 :
- `<département>.json.gz` : communes (indice, éclairage, contour IGN simplifié) et activité par cellule. Lu à la demande,
  12 départements au plus en mémoire ;
- `index.json` : rectangle de chaque département ;
- `formes.json.gz` : contours simplifiés des départements, intercommunalités et communes (frontières communes identiques) ;
- `apercu.json.gz` : niveaux des vues larges, arrondissements et villes signalées.

À Paris et Lyon, l'arrondissement d'une cellule est celui de la majorité des adresses Sirene qu'elle contient. À Marseille,
il vient des contours des 111 quartiers (`marseille-quartiers.json`), qui donnent aussi le nom du quartier.

Mise à jour (fichiers à télécharger : voir l'en-tête du script ; environ 3 Go, 1 minute de calcul) :

```
python3 apps/server/scripts/france/construire.py <dossier>
python3 apps/server/scripts/france/formes.py <dossier>
npm run build -w @sheapherd/core
npx tsx apps/server/scripts/france/apercu.ts
```

Après un changement de formule, relancer seulement les deux dernières commandes.

Pour affiner une ville : importer son inventaire de lampadaires s'il est publié en Licence Ouverte (Brest, Mulhouse,
Haute-Savoie…). Celui de Paris est sous ODbL, à garder séparé.

## API

`GET /vigilance?south=&west=&north=&east=&night=true|false` renvoie les cellules dont le centre est dans le rectangle,
avec `level` (`null` = pas de données), `label`, `factors`, `polygon` et `highShare`, plus le découpage choisi (`kind`), les
villes signalées (`hotSpots`) et les `sources`. `resolution` vaut 9 pour les cellules fines et 8 sinon, pour les versions
de l'app installées avant ce découpage.
