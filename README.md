# Sheapherd

Application de sécurité pour les femmes, les voyageurs et toute personne qui se déplace seule.

- **Carte des zones** : chaque quartier reçoit un niveau de danger (0 à 4) calculé à partir des signalements (vols, agressions, harcèlement, pickpockets, rues mal éclairées), pondérés par leur gravité, leur ancienneté et leur vérification.
- **Navigation sûre** : l'itinéraire privilégie les rues fréquentées, équipées de caméras et éclairées, quitte à faire un petit détour.
- **SOS et entraide** : une alerte prévient les contacts et les **Gardiens** à proximité (personnes inscrites pour aider).
- **Abonnement et récompenses** : une partie des abonnements finance un fonds. Un Gardien est récompensé uniquement si **une plainte a été déposée** et que **l'auteur a été retrouvé**.

> Statut : prototype (v0.1). Les données incluses sont fictives (démo autour du Vieux-Port de Marseille).

## Structure

```
packages/core   Logique métier en TypeScript, testée : score de danger, itinéraire sûr, règles de récompense
apps/server     API REST (Express) : zones, signalements, itinéraires, alertes SOS, récompenses
apps/mobile     Application mobile (Expo / React Native) : carte, signalement, SOS, abonnements
apps/gardien    Application des Gardiens (Expo / React Native) : voir docs/APP-GARDIENS.md
docs/           Architecture, feuille de route, modèle d'abonnement, aspects légaux
```

## Démarrer

Prérequis : Node.js 20 ou plus.

```bash
npm install
npm test            # tests du cœur et de l'API
npm run dev:server  # API sur http://localhost:4000
```

Application mobile (dans un autre terminal) :

```bash
cd apps/mobile
npm install
npx expo start      # scanner le QR code avec Expo Go
```

Sur un téléphone (même Wi-Fi que l'ordinateur), l'app trouve toute seule l'adresse du serveur. Pas à pas : [docs/TESTER-SUR-TELEPHONE.md](docs/TESTER-SUR-TELEPHONE.md).

## API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/zones` | Zones avec score et niveau de danger |
| GET | `/zones/at?lat=&lng=` | Niveau de danger à une position |
| GET | `/vigilance?south=&west=&north=&east=&night=` | Niveaux de vigilance sur la grille H3 (Marseille) |
| GET / POST | `/incidents` | Lire ou créer un signalement |
| GET | `/itineraires?from=lat,lng&to=lat,lng&night=true` | 3 itinéraires à pied sur les rues de Marseille (OSM) |
| GET | `/route?from=&to=&night=true` | Itinéraire de démonstration (ancien graphe fictif) |
| GET | `/plans` | Offres d'abonnement |
| POST | `/alerts` | Déclencher un SOS |
| POST | `/alerts/:id/respond` | Un Gardien prend en charge l'alerte |
| POST | `/alerts/:id/resolve` | Clôturer l'alerte |
| POST | `/alerts/:id/claims` | Demande de récompense d'un Gardien |
| POST | `/claims/:id/offender-identified` | Modération : l'auteur a été retrouvé |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Feuille de route](docs/ROADMAP.md)
- [Niveaux de vigilance](docs/VIGILANCE.md)
- [Navigation sûre](docs/NAVIGATION.md)
- [Tester sur téléphone](docs/TESTER-SUR-TELEPHONE.md)
- [Style de l'app (façon Kamto)](docs/DESIGN.md)
- [Abonnements et récompenses](docs/ABONNEMENT-RECOMPENSES.md)
- [Aspects légaux et sécurité](docs/LEGAL-SECURITE.md)
