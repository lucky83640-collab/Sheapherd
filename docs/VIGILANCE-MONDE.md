# Niveaux de vigilance hors de France

La France garde sa méthode ([VIGILANCE.md](VIGILANCE.md)). Les autres pays partagent celle-ci, un dossier par pays dans
`apps/server/data/pays/`.

## Règles

- **Chaque zone est comparée à la moyenne de son propre pays.** Chaque pays compte et déclare les faits à sa façon : un
  niveau « élevé » à Londres et à Paris ne veut pas dire la même chose en nombre de faits.
- Un pays entre dans l'app seulement si ses chiffres sont **officiels, réutilisables et plus fins que la région**.
- Sans chiffres : « Pas de données », en gris. Jamais de niveau inventé.
- Aucune donnée sociale ou ethnique.

## Calcul

```
Vigilance(cellule) = Prior_district × Lieu × Nuit × Bars × θ_signalements
```

| Facteur | Effet |
|---|---|
| Prior du district | comme en France : √indice, borné entre ×0,7 et ×1,6 (indice 1 = moyenne du pays par habitant) |
| Lieu, si la police publie des positions | faits de la cellule et de ses voisines, rapportés à la moyenne du district : √, borné entre ×0,7 et ×1,6 |
| Lieu, sinon | type de lieu (commerces), comme en France : une estimation |
| Nuit | ×1,1 ; ×1,2 en plus s'il y a au moins 4 bars |
| Signalements | comme en France |

Seuils et libellés : ceux de la France. Les vues larges sont des hexagones de 7, 20, 50 ou 130 km, sans contours
administratifs (ceux d'OpenStreetMap sont sous ODbL).

Les commerces et bars viennent du thème « places » d'Overture Maps (CDLA-Permissive 2.0, Apache 2.0, CC0).

## Pays couverts

### Royaume-Uni (GB)

- **Faits** : data.police.uk, novembre 2023 à octobre 2026, positions arrondies au milieu de rue le plus proche. Open
  Government Licence v3.0. Indicateurs : violences et violences sexuelles, vols avec violence, vols à la personne.
- **Sans données** : l'Écosse (Police Scotland ne publie pas sur ce site) et le Grand Manchester (absent de l'archive).
- **Population d'un district** : nombre de LSOA × 1 700 habitants, une approximation.
- **Irlande du Nord** : un seul district, car les faits n'y ont pas de code de zone. Les différences locales restent mesurées.
- Les violences comprennent les violences familiales, que la source ne sépare pas : les quartiers d'habitation peuvent
  être un peu surestimés par rapport à la France, où elles sont exclues.
- La source donne le mois, pas l'heure : l'effet de la nuit est une hypothèse.
- La police des transports est écartée : elle ne publie qu'une partie des mois.

### Colombie (CO)

- **Faits** : Policía Nacional et Ministerio de Defensa, 2023-2025, par municipalité (1 122). Indicateurs : vols à la
  personne, violences sexuelles, coups et blessures volontaires (hors accidents de la route).
- **Dans une municipalité, les différences sont une estimation** d'après le type de lieu, Bogotá comprise.
- **Population** : seuls les 5-16 ans sont publiés par municipalité sur ce portail ; on les ramène à la population du
  pays. Les grandes villes, moins jeunes, sont sous-comptées (Bogotá : 6,3 millions au lieu de près de 8), donc leur
  indice est un peu surestimé.
- **Licence CC BY-SA 4.0** : le dossier `data/pays/CO` est lui aussi sous CC BY-SA 4.0, à garder séparé des autres pays.
- 13 petites municipalités n'ont pas de chiffres ou pas de population : « Pas de données ».

## Mettre à jour

```
python3 apps/server/scripts/pays/lieux.py <dossier> GB 49.8 -8.7 60.9 1.8
python3 apps/server/scripts/pays/royaume_uni.py <archive.zip> <dossier>/lieux-GB.parquet

python3 apps/server/scripts/pays/lieux.py <dossier> CO -4.3 -82 13.5 -66.8
python3 apps/server/scripts/pays/colombie.py <dossier>/lieux-CO.parquet
```

Ajouter un pays : un script qui prépare `facts`, `area_of` et `areas`, puis appelle `commun.write`. Le serveur prend tout
dossier présent dans `data/pays/`.
