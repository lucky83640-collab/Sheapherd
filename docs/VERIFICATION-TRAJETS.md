# Vérification des trajets

Vérification du 27 décembre 2026, données OpenStreetMap du 21 décembre 2026. On ne peut pas contrôler tous les trajets
possibles : on en tire un grand nombre au hasard et on contrôle chacun automatiquement.

## Résultat

| | |
|---|---|
| Communes testées | 1 483 : les 485 de plus de 20 000 habitants (hors Pacifique) et 998 plus petites tirées au hasard |
| Demandes (départ, arrivée, jour ou nuit) | 55 420 |
| Trajets calculés | 55 320 (99,8 %) |
| Pas de trajet | 5 : 4 vers ou depuis une île, 1 de nuit à Saint-Joseph (La Réunion) |
| Point à plus de 300 m d'une rue ouverte aux piétons | 95, refusés avec un message clair |
| Trajet recommandé plus exposé que le plus rapide | 0 |
| Rue interdite aux piétons empruntée | 0 sur 2 718 055 morceaux de rue |
| Longueur supérieure à 3 fois la ligne droite + 500 m | 231 (0,4 %) |
| Temps de calcul | 8 ms en moyenne, moins de 0,7 s au pire (trajets de 5 km au plus) |

En moyenne, l'exposition totale du trajet recommandé est 2 % plus basse que celle du plus rapide.

## Contrôles de chaque trajet (`apps/server/scripts/verifier-trajets.ts`)

- départ et arrivée à moins de 300 m des points demandés, tracé continu d'un carrefour au suivant ;
- longueur annoncée égale à celle du tracé, jamais plus courte que la ligne droite, durée cohérente ;
- le plus rapide est le plus court ; le recommandé n'a jamais une exposition totale plus élevée ;
- la nuit, aucun passage fermé la nuit ; parts « éclairé » et « inconnu » recalculées ;
- indications complètes, du départ à l'arrivée.

**Accès** : chaque morceau de rue emprunté est recherché dans les données OpenStreetMap d'origine, avec des règles écrites à
part : ni autoroute, ni voie express sans trottoir, ni `foot=no`, ni accès privé.

**Deuxième calcul** (26 décembre, avant la correction des rues nommées ci-dessous) : 500 trajets dans les 25 plus grandes villes, refaits avec un autre programme (Dijkstra de SciPy sur les données
brutes). 97,8 % des longueurs à moins de 5 % d'écart, 98,8 % à moins de 10 %. Les 122 paires au détour suspect ont aussi été
refaites : 94 % donnent la même longueur, donc OpenStreetMap ne contient pas de chemin plus court.

**Carte de l'IGN** (BD TOPO, trajet piéton le plus court de la Géoplateforme, 27 décembre 2026), une source différente :

| | 500 trajets, 25 plus grandes villes | 122 détours suspects |
|---|---|---|
| À moins de 5 % d'écart | 79 % | 33 % |
| À moins de 10 % | 90 % | 42 % |
| À moins de 20 % | 96 % | 52 % |
| L'IGN trouve nettement plus court (nous : plus de 20 % de plus) | 8 | 42 |
| Nous trouvons nettement plus court (plus de 20 % de moins) | 10 | 16 |

Avant correction, l'IGN trouvait nettement plus court dans 49 détours. Chacun a été comparé aux données OpenStreetMap brutes, avec et
sans nos règles d'accès :

| Cause | Cas |
|---|---|
| Règle trop stricte, **corrigée** : vraie rue avec un nom, saisie comme allée de maison (`service=driveway`) | 7 |
| Passage privé, interdit aux piétons ou fermé par une barrière dans OpenStreetMap (résidence, voie express, base militaire…) : écarté exprès | 19 |
| Passage ou raccord absent d'OpenStreetMap | 19 |
| Passage non interdit, écarté par prudence : allée de maison sans nom (Orvault, Lutzelhouse), piste cyclable (Bègles), sentier à peine visible (Etsaut) | 4 |

Une allée de maison qui porte un nom de rue, sans accès restreint ni mention « privé », est désormais traitée comme une rue. Cela
concerne plus de 40 000 voies en France. Dans les 19 cas absents, on ne sait pas si le passage de l'IGN est ouvert à tous. À l'inverse,
nos trajets nettement plus courts peuvent passer par un chemin que l'IGN ne connaît pas.

## Ce que la vérification ne garantit pas

- Une erreur dans OpenStreetMap (portail oublié, passage fermé depuis) reste possible. L'IGN confirme les longueurs, pas que
  chaque passage est ouvert ; personne n'a marché ces trajets.
- L'exposition est une estimation (vigilance, éclairage, type de rue), pas une mesure du danger réel.
- Dans 2 % des cas, le trajet recommandé, moins exposé au total, contient un court passage plus exposé que le pire passage du
  plus rapide. L'app le montre en pointillés orange.
- L'éclairage n'est renseigné que pour une partie des rues : en France, 4 % de la longueur du réseau est connue comme éclairée,
  surtout en ville. Ailleurs l'app dit « éclairage inconnu ». Pour une commune qui éteint la nuit (Clermont-Ferrand, Annecy…),
  tout est « inconnu ».
- En Nouvelle-Calédonie et en Polynésie, les rues sont là mais pas les zones de vigilance : trajets non vérifiés.

## Bilan par ville

Les 30 plus grandes villes. « Exposition » : trajet recommandé par rapport au plus rapide. Éclairage : trajets recommandés, la nuit.

| Ville | Trajets calculés | Détours suspects | Exposition | Éclairé | Inconnu |
|---|---|---|---|---|---|
| Paris | 600 / 600 | 0 | −7 % | 98 % | 2 % |
| Marseille | 600 / 600 | 0 | −5 % | 98 % | 0 % |
| Lyon | 600 / 600 | 0 | −6 % | 94 % | 6 % |
| Toulouse | 600 / 600 | 0 | −4 % | 61 % | 38 % |
| Nice | 200 / 200 | 2 | −6 % | 64 % | 35 % |
| Nantes | 200 / 200 | 2 | −5 % | 90 % | 10 % |
| Montpellier | 200 / 200 | 0 | −3 % | 66 % | 34 % |
| Strasbourg | 200 / 200 | 0 | −4 % | 74 % | 26 % |
| Bordeaux | 200 / 200 | 0 | −4 % | 68 % | 32 % |
| Lille | 200 / 200 | 0 | −4 % | 81 % | 19 % |
| Rennes | 200 / 200 | 2 | −5 % | 79 % | 21 % |
| Toulon | 196 / 200 | 0 | −2 % | 38 % | 62 % |
| Reims | 200 / 200 | 0 | −4 % | 55 % | 45 % |
| Saint-Étienne | 200 / 200 | 0 | −5 % | 65 % | 34 % |
| Le Havre | 200 / 200 | 2 | −3 % | 77 % | 22 % |
| Villeurbanne | 200 / 200 | 0 | −3 % | 97 % | 3 % |
| Dijon | 200 / 200 | 0 | −5 % | 91 % | 8 % |
| Angers | 200 / 200 | 0 | −6 % | 77 % | 22 % |
| Grenoble | 200 / 200 | 0 | −6 % | 95 % | 4 % |
| Saint-Denis (La Réunion) | 200 / 200 | 12 | −1 % | 14 % | 85 % |
| Nîmes | 200 / 200 | 0 | −3 % | 35 % | 62 % |
| Aix-en-Provence | 200 / 200 | 0 | −3 % | 45 % | 52 % |
| Saint-Denis (93) | 200 / 200 | 0 | −3 % | 41 % | 59 % |
| Clermont-Ferrand | 200 / 200 | 0 | −1 % | 0 % | 100 % |
| Le Mans | 200 / 200 | 0 | −3 % | 77 % | 23 % |
| Brest | 200 / 200 | 0 | −3 % | 60 % | 39 % |
| Tours | 200 / 200 | 0 | −5 % | 99 % | 1 % |
| Amiens | 200 / 200 | 0 | −3 % | 22 % | 78 % |
| Annecy | 200 / 200 | 0 | −2 % | 0 % | 99 % |
| Limoges | 200 / 200 | 0 | −4 % | 63 % | 36 % |

## Lampadaires, caméras et type de rue : ce qui change le trajet

Trajets de 600 m à 2,5 km tirés au hasard au centre de Marseille. Trajet recommandé, par rapport au plus rapide :

| | Avant | Maintenant |
|---|---|---|
| Nuit : trajets qui changent grâce à l'éclairage (60 trajets) | 9 % | 78 % |
| Nuit : trajets qui changent grâce aux caméras (60 trajets) | 52 % | 72 % |
| Nuit : part de grandes rues, 38 % pour le plus rapide (60 trajets) | 51 % | 46 % |
| Nuit : lampadaires pour 100 m, 8,55 pour le plus rapide (148 trajets) | non mesuré | 9,18 |
| Jour : caméras par km, 7,2 pour le plus rapide (148 trajets) | non mesuré | 8,7 |
| Nuit : longueur en plus (60 trajets) | 2 % | 4 % |

Les premiers réglages donnaient trop de poids au type de rue. À Marseille, les lampadaires étaient de plus comptés par cellule
d'environ 350 m : 99 % des rues du centre passaient pour éclairées, et l'éclairage ne départageait presque plus rien.

## Refaire la vérification

```
cd apps/server
RUES_DIR=/chemin/rues GRAINE=1 npx tsx scripts/verifier-trajets.ts communes.json /tmp/bilan
```

`communes.json` : `[{ "code": "69123", "nom": "Lyon", "population": 519127, "trajets": 300 }]`. Changer `GRAINE` tire d'autres trajets.
Le script peut se répartir sur plusieurs processus : ajouter `0 4`, `1 4`, `2 4` et `3 4`.
