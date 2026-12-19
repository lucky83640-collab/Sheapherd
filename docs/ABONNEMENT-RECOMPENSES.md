# Abonnements et récompenses

## Offres (proposition)

| Offre | Prix | Contenu |
|---|---|---|
| Gratuit | 0 € | Carte des zones, itinéraire sûr, signalement, SOS vers ses contacts |
| Protection | 4,99 € / mois | Alerte aux Gardiens proches, partage de trajet en direct, aide au dépôt de plainte |
| Gardien | 0 € | Reçoit les alertes proches, éligible aux récompenses après vérification d'identité |

30 % des abonnements Protection alimentent le fonds de récompenses.

## Parcours d'une récompense

> **Aucun paiement réel n'est développé.** Rémunérer un Gardien au résultat est le principal risque juridique
> du projet (sécurité privée / CNAPS, dénonciation calomnieuse). Les règles ci-dessous servent à préparer
> l'avis d'un avocat, pas à verser de l'argent.

1. Une personne abonnée déclenche un SOS.
2. Un ou plusieurs Gardiens répondent et interviennent.
3. La personne aidée **dépose plainte** et transmet la référence (jamais publique).
4. La personne aidée **confirme** l'intervention du Gardien.
5. Un modérateur vérifie que **l'auteur a été retrouvé** (information de la victime ou des autorités).
6. Un modérateur vérifie une **preuve incontestable** de l'intervention (voir ci-dessous).
7. La demande devient éligible, avec un montant calculé comme ci-dessous.

Statuts : `en_attente_plainte` → `en_attente_enquete` → `en_attente_preuve` → `eligible` → `payee` (ou `refusee`).

### Preuve incontestable (demande d'Antoine, 19 déc. 2026)

Chaque preuve est vérifiée par un modérateur avant d'être enregistrée. Il faut :

- **toujours** la présence GPS du Gardien sur place pendant l'alerte (trace de l'app) ;
- **et** soit une **attestation officielle** (forces de l'ordre ou pièce judiciaire mentionnant l'aide du Gardien),
  soit **une vidéo horodatée filmée depuis l'app ET un témoin indépendant** à l'identité vérifiée.

La parole de la victime seule, ou une vidéo seule, ne suffit pas.

### Montant proportionnel et progressif (demande d'Antoine, 19 déc. 2026)

1. **Fonds du mois** = abonnements Protection actifs × 4,99 € × 30 %.
2. **Base** = 0,5 % du fonds du mois, bornée entre 20 € et 500 €. Plus il y a d'abonnés, plus la récompense est élevée.
3. **Progression** selon les récompenses déjà validées pour ce Gardien : 0 → ×1 ; 1-2 → ×1,25 ; 3-5 → ×1,5 ; 6 et plus → ×2.
4. Montant **partagé** entre les Gardiens qui ont répondu, plafonné à 500 €.
5. Jamais plus que **ce qui reste dans le fonds** du mois : si le fonds est vide, la demande attend.

Exemples avec un seul Gardien : 1 000 abonnés → fonds 1 497 €, récompense 20 € (minimum) ;
10 000 abonnés → fonds 14 970 €, récompense 74,85 €, puis 93,56 € à partir de la 2e récompense.
Les pourcentages sont des hypothèses à valider.

Code : `packages/core/src/rewards.ts` (`hasUndeniableProof`, `rewardAmount`, `evaluateClaim`).

## Garde-fous

- Les Gardiens ne doivent jamais se mettre en danger ni faire justice eux-mêmes : leur rôle est d'être présents, d'alerter et de témoigner.
- Aucune récompense sans plainte ni sans confirmation de la victime, pour éviter les fausses alertes arrangées.
- Plafond par intervention et par Gardien, et vérification d'identité avant tout versement.
