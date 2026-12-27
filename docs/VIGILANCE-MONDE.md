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

### Pays-Bas (NL)

- **Faits** : politie et CBS, 2023-2025, par quartier (14 820 *buurten*), CC BY 4.0. Indicateurs : violences et violences
  sexuelles, vols avec violence dans la rue, vols à la tire. Les faits d'un quartier sont répartis entre ses cellules
  selon l'activité.
- Les fiches de quartier de CBS contiennent l'origine et les revenus des habitants : le script ne lit que leur nombre.

### États-Unis (US) : New York et Chicago ; Canada (CA) : Toronto

- **Faits** localisés, 2023-2025 : NYPD, Chicago Police Department, Toronto Police Service. Indicateurs : vols avec violence
  et violences. New York et Chicago : violences aggravées seulement, comme le taux du FBI ; Toronto : toutes les voies de fait.
- Il n'y a pas de base nationale par quartier : **la moyenne du pays vient des taux nationaux officiels** (FBI,
  Statistique Canada). Ces grandes villes ressortent donc plus haut que si on les comparait à elles-mêmes.
- Ailleurs dans ces pays : pas de zones affichées.
- Conditions à respecter : ne jamais chercher l'adresse exacte d'un fait (Chicago), ne pas utiliser les noms ou logos des
  polices comme une approbation. Chicago et New York ne nomment pas de licence type, seulement des conditions
  d'utilisation : **à faire relire avant un lancement commercial**.

### Espagne (ES), Norvège (NO), Finlande (FI), Irlande (IE)

Aucun de ces pays ne publie plus fin que la commune ou le district : **à l'intérieur, les différences sont une estimation**
d'après le type de lieu, comme en France. La nuit est une hypothèse.

| Pays | Faits | Découpage | Licence |
|---|---|---|---|
| Espagne | ministère de l'Intérieur, 2023-2025 : vols avec violence, blessures volontaires, vols simples | 427 communes de plus de 20 000 habitants ; ailleurs, un seul chiffre pour le reste de chaque province | réutilisation commerciale permise, source et date à citer ; population et contours INE : CC BY 4.0 |
| Norvège | SSB, 2024-2025 : violences, vols | 357 communes, dont 43 petites sans chiffres publiés (gris) | CC BY 4.0 |
| Finlande | Tilastokeskus, 2023-2025 : vols avec violence, agressions, vols à la personne | 308 communes | CC BY 4.0 |
| Irlande | CSO, 2023-2025 : vols avec violence, agressions avec blessure, vols à la personne | 21 zones : divisions de police réunies par comté | CC BY 4.0 |

- **Une grande ville n'a qu'un chiffre** (Madrid, Barcelone, Oslo, Helsinki) : la carte ne distingue pas ses quartiers réels.
- Irlande : les contours des divisions de police ne sont pas publiés. Les six de Dublin et les trois de Cork sont réunies.
- Communes touristiques (Baléares, Canaries, Costa Blanca) : les faits sont rapportés aux seuls habitants, leur indice
  est donc surestimé.
- Norvège : les vols comprennent tous les vols de biens, la table par commune ne sépare pas les vols à la personne.

## Pays écartés pour l'instant

- **Allemagne** (BKA, par Kreis, dl-de/by-2-0), **Danemark** (Danmarks Statistik, par commune, CC BY 4.0) : bonnes sources,
  mais leurs sites coupent la connexion du script. Il faut fournir les fichiers à la main.
- **Suède** (Brå, par commune, réutilisation libre) : le certificat du site est mal installé, le script refuse de s'y connecter.
- **Belgique** : la police fédérale interdit de réutiliser son contenu sans accord écrit préalable.
- **Suisse** : seuls les cambriolages du canton de Zurich ont été trouvés par commune.
- **Afrique du Sud** (par commissariat) : téléchargement réservé aux comptes inscrits. **Nouvelle-Zélande** : rapports
  interactifs, sans fichier trouvé. **Rio de Janeiro** : les contours des secteurs de police n'ont pas de licence indiquée.

- **Mexico, Victoria (Australie)** : les données existent, mais les portails refusent les connexions du script.
- **Nouvelle-Galles du Sud (Australie)** : chiffres par quartier disponibles (BOCSAR, CC BY) ; il manque les contours et la
  population des quartiers (bureau australien des statistiques).

## Mettre à jour

```
python3 apps/server/scripts/pays/lieux.py <dossier> GB 49.8 -8.7 60.9 1.8
python3 apps/server/scripts/pays/royaume_uni.py <archive.zip> <dossier>/lieux-GB.parquet

python3 apps/server/scripts/pays/lieux.py <dossier> CO -4.3 -82 13.5 -66.8
python3 apps/server/scripts/pays/colombie.py <dossier>/lieux-CO.parquet

python3 apps/server/scripts/pays/lieux.py <dossier> NL 50.7 3.3 53.6 7.3
python3 apps/server/scripts/pays/pays_bas.py <dossier>/lieux-NL.parquet

python3 apps/server/scripts/pays/lieux.py <dossier> US 40.45 -74.3 40.95 -73.65 41.6 -87.95 42.05 -87.5
python3 apps/server/scripts/pays/lieux.py <dossier> CA 43.55 -79.65 43.87 -79.1
python3 apps/server/scripts/pays/amerique_nord.py <dossier>

python3 apps/server/scripts/pays/lieux.py <dossier> ES 35.1 -9.4 43.9 4.5 27.5 -18.3 29.5 -13.3
python3 apps/server/scripts/pays/lieux.py <dossier> NO 57.8 4 71.3 31.5
python3 apps/server/scripts/pays/lieux.py <dossier> FI 59.6 19 70.2 31.7
python3 apps/server/scripts/pays/lieux.py <dossier> IE 51.3 -10.8 55.5 -5.9
python3 apps/server/scripts/pays/europe.py <dossier>
```

Ajouter un pays : un script qui prépare `facts`, `area_of` et `areas`, puis appelle `commun.write`. Le serveur prend tout
dossier présent dans `data/pays/`.
