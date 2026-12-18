# Architecture

## Vue d'ensemble

```
App mobile (Expo)  ──HTTP──▶  API (Node / Express)  ──▶  Base de données (PostgreSQL + PostGIS, à venir)
                                     │
                                     ├── @sheapherd/core (score de danger, itinéraire, récompenses)
                                     ├── Notifications push (Expo Push / FCM, à venir)
                                     └── Paiements (Stripe Billing + Stripe Connect, à venir)
```

## Score de danger d'une zone

Chaque incident pèse : `poids catégorie × gravité × décroissance × confiance`.

- Catégorie : agression 3, harcèlement 2,5, vol 2, pickpocket 1,5, éclairage 1, autre 1.
- Décroissance : le poids est divisé par 2 tous les 90 jours.
- Confiance : un signalement non vérifié compte pour moitié.

La somme est convertie en score de 0 à 100, puis en niveau 0 (sûr) à 4 (très dangereux). Code : `packages/core/src/risk.ts`.

## Itinéraire sûr

Le réseau de rues est un graphe. Chaque tronçon coûte `longueur × facteur`, où le facteur :

- augmente avec le niveau de danger de la zone traversée ;
- diminue avec la fréquentation et le nombre de caméras ;
- augmente la nuit si la rue n'est pas éclairée ;
- ne descend jamais sous 0,4 (un détour reste un détour).

L'algorithme de Dijkstra cherche le chemin de coût minimal. Code : `packages/core/src/routing.ts`.

## Sources de données prévues

| Donnée | Source envisagée |
|---|---|
| Réseau de rues, éclairage | OpenStreetMap (tags `lit`, `highway`) |
| Caméras | OpenStreetMap (`man_made=surveillance`), données ouvertes des villes |
| Fréquentation | Points d'intérêt OSM (commerces ouverts tard, transports), puis données agrégées et anonymes de l'app |
| Délinquance | Données ouvertes du ministère de l'Intérieur (par commune), signalements vérifiés des utilisateurs |

## Prochaine étape technique

Remplacer le stockage en mémoire (`apps/server/src/store.ts`) par PostgreSQL + PostGIS, et le graphe de démo par un import OpenStreetMap (ou un moteur de routage comme Valhalla / GraphHopper avec des coûts personnalisés).
