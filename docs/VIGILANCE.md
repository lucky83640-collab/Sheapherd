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
| Éclairage (nuit seulement) | Marseille Éclairage 2023 (Licence Ouverte) | ≥ 8 points lumineux ×0,85, < 3 ×1,3 | `lightingEffect` |
| Signalements | Utilisateurs Sheapherd | ×1 tant que moins de 3 personnes distinctes, puis lissage bayésien empirique borné entre ×0,8 et ×2,5 | `reportsEffect` |

Seuils : < 0,95 habituelle · ≥ 0,95 légère · ≥ 1,15 modérée · ≥ 1,5 élevée · ≥ 2 très élevée.
Les poids sont des hypothèses à calibrer (voir le rapport de recherche du projet).

Règles :
- aucune donnée sociale (QPV, revenus, origine) n'entre dans le calcul ;
- chaque cellule affiche ses facteurs et ses sources ;
- le libellé parle d'un lieu à un moment, jamais des personnes qui y vivent.

## Données

- `apps/server/data/marseille.json` : arrondissements, centre approximatif et taux.
  **Les taux actuels sont fictifs (`"demo": true`)**, l'API renvoie `demo: true` et l'app affiche « Données de démo ».
  À remplacer par l'import SSMSI (catégories : violences physiques hors cadre familial, violences sexuelles, vols avec violence).
- `apps/server/data/marseille-eclairage.json` (optionnel) : tableau `[[lat, lng], …]` des points lumineux.
  Absent : l'éclairage est neutre.
- Les arrondissements sont attribués par centre le plus proche, en attendant les contours officiels.

## API

`GET /vigilance?south=&west=&north=&east=&night=true|false` renvoie les cellules dont le centre est
dans le rectangle (1 500 au plus), avec `level`, `label`, `factors`, `polygon` et les `sources`.
