# Abonnements et récompenses

## Offres (proposition)

| Offre | Prix | Contenu |
|---|---|---|
| Gratuit | 0 € | Carte des zones, itinéraire sûr, signalement, SOS vers ses contacts |
| Protection | 4,99 € / mois | Alerte aux Gardiens proches, partage de trajet en direct, aide au dépôt de plainte |
| Gardien | 0 € | Reçoit les alertes proches, éligible aux récompenses après vérification d'identité |

30 % des abonnements Protection alimentent le fonds de récompenses.

## Parcours d'une récompense

1. Une personne abonnée déclenche un SOS.
2. Un ou plusieurs Gardiens répondent et interviennent.
3. La personne aidée **dépose plainte** et transmet la référence (jamais publique).
4. La personne aidée **confirme** l'intervention du Gardien.
5. Un modérateur vérifie que **l'auteur a été retrouvé** (information de la victime ou des autorités).
6. La demande devient éligible : 50 € partagés entre les Gardiens qui ont répondu, versés par virement.

Statuts : `en_attente_plainte` → `en_attente_enquete` → `eligible` → `payee` (ou `refusee`).

Code : `packages/core/src/rewards.ts`.

## Garde-fous

- Les Gardiens ne doivent jamais se mettre en danger ni faire justice eux-mêmes : leur rôle est d'être présents, d'alerter et de témoigner.
- Aucune récompense sans plainte ni sans confirmation de la victime, pour éviter les fausses alertes arrangées.
- Plafond par intervention et par Gardien, et vérification d'identité avant tout versement.
