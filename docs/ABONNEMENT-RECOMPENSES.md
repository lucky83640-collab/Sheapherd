# Abonnements et récompenses

## Offres

| Offre | Prix | Contenu |
|---|---|---|
| Gratuit | 0 € | Carte des zones, itinéraire sûr, signalement, appels d'urgence (17, 112, SMS au 114) |
| Protection | 2 € / mois | 1 alerte par mois aux Gardiens proches, non cumulable (perdue à la fin du mois si elle n'est pas utilisée) ; après une alerte, plainte obligatoire pour en utiliser une autre |
| Gardien | 0 € | Reçoit les alertes proches, éligible aux récompenses après vérification d'identité |

Prix et contenu de Protection décidés par Antoine le 26 déc. 2026. La limite d'une alerte et l'obligation
de porter plainte ne concernent que l'aide des Gardiens : les appels d'urgence restent gratuits et illimités. Le serveur applique
l'abonnement, la limite mensuelle et la plainte, avec un abonnement de test gratuit. Le paiement n'est pas développé :
hors essais, l'app affiche « bientôt disponible ». Détail : `APP-GARDIENS.md`.

Risque connu de la plainte obligatoire : certaines victimes pourraient ne plus oser alerter. À revoir avec l'avocat.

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

1. **Fonds du mois** = abonnements Protection actifs × 2 € × 30 %.
2. **Base** = 0,5 % du fonds du mois, bornée entre 20 € et 500 €. Plus il y a d'abonnés, plus la récompense est élevée.
3. **Progression** selon les récompenses déjà validées pour ce Gardien : 0 → ×1 ; 1-2 → ×1,25 ; 3-5 → ×1,5 ; 6 et plus → ×2.
4. Montant **partagé** entre les Gardiens qui ont répondu, plafonné à 500 €.
5. Jamais plus que **ce qui reste dans le fonds** du mois : si le fonds est vide, la demande attend.

Exemples avec un seul Gardien : 1 000 abonnés → fonds 600 €, récompense 20 € (minimum) ;
10 000 abonnés → fonds 6 000 €, récompense 30 €, puis 37,50 € à partir de la 2e récompense.
Les pourcentages sont des hypothèses à valider.

Code : `packages/core/src/rewards.ts` (`hasUndeniableProof`, `rewardAmount`, `evaluateClaim`).

## Garde-fous

- Les Gardiens ne doivent jamais se mettre en danger ni faire justice eux-mêmes : leur rôle est d'être présents, d'alerter et de témoigner.
- Aucune récompense sans plainte ni sans confirmation de la victime, pour éviter les fausses alertes arrangées.
- Plafond par intervention et par Gardien, et vérification d'identité avant tout versement.
