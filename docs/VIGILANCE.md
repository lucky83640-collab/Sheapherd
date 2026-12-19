# Niveaux de vigilance (grille H3)

La carte affiche des **niveaux de vigilance** sur une grille hexagonale H3 de résolution 9
(cellules d'environ 0,1 km², ~170 m de côté). Première ville : Marseille.

## Calcul

```
Vigilance(cellule, jour|nuit) = Prior_arrondissement × Environnement × θ_signalements
```

| Facteur | Source | Effet | Code |
|---|---|---|---|
| Prior d'arrondissement | SSMSI, base communale (Licence Ouverte 2.0) | √(taux / médiane), borné entre ×0,7 et ×1,4 | `priorEffect` |
| Éclairage (nuit seulement) | Marseille Éclairage 2023 (Licence Ouverte) | ≥ 30 points lumineux par cellule ×0,85, < 10 ×1,3 (médiane : 33) | `lightingEffect` |
| Signalements | Utilisateurs Sheapherd | ×1 tant que moins de 3 personnes distinctes, puis lissage bayésien empirique borné entre ×0,8 et ×2,5 | `reportsEffect` |

Seuils : < 0,95 habituelle · ≥ 0,95 légère · ≥ 1,15 modérée · ≥ 1,5 élevée · ≥ 2 très élevée.
Les poids sont des hypothèses à calibrer (voir le rapport de recherche du projet).

Règles :
- aucune donnée sociale (QPV, revenus, origine) n'entre dans le calcul ;
- chaque cellule affiche ses facteurs et ses sources ;
- le libellé parle d'un lieu à un moment, jamais des personnes qui y vivent.

## Données

- `apps/server/data/marseille.json` : arrondissements, centre approximatif et indice SSMSI 2023-2025.
  Mise à jour : `node apps/server/scripts/import-ssmsi.mjs <base-communale.csv.gz>` (fichier « COM … csv compressé » sur data.gouv.fr).
  Indicateurs : violences physiques hors cadre familial, violences sexuelles, vols violents sans arme. Comme leurs unités
  diffèrent, on ne les additionne pas : indice = moyenne géométrique des ratios à la médiane des arrondissements.
  Limite connue : les taux sont rapportés aux habitants, ce qui gonfle l'hypercentre (1er, 2e, 6e) où passent beaucoup
  de visiteurs. Le plafond du prior (×1,4) limite cet effet.
- `apps/server/data/marseille-eclairage.json` : 57 196 points d'éclairage public comptés par cellule H3.
  Mise à jour : `node apps/server/scripts/import-eclairage.mjs MARSEILLE_ECLAIRAGE_2023.csv`.
  Limites : inventaire figé depuis 2024 (reprise par la Métropole), sans horaires d'extinction ; les voies
  éclairées par d'autres gestionnaires (autoroutes, privé) comptent comme sombres. Fichier absent : éclairage neutre.
- `apps/server/data/marseille-quartiers.json` : contours des 111 quartiers historiques (Licence Ouverte), chacun rattaché
  à son arrondissement. Une cellule appartient au quartier qui contient son centre ; les cellules hors de la ville
  (mer, communes voisines) sont exclues. Mise à jour : `node apps/server/scripts/import-quartiers.mjs quartiers-marseille.geojson`.

## API

`GET /vigilance?south=&west=&north=&east=&night=true|false` renvoie les cellules dont le centre est
dans le rectangle (1 500 au plus), avec `level`, `label`, `factors`, `polygon` et les `sources`.
