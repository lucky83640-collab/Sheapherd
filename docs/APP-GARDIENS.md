# App des Gardiens

Application séparée (`apps/gardien`) pour les personnes qui offrent leur aide. Même style que l'app principale,
avec une icône sur fond bleu pour ne pas les confondre.

Son nom suit la langue du téléphone, comme l'app principale : **Berger Gardien** en français, **Shepherd Gardien** ailleurs
(`apps/gardien/locales`, et `APP_NAME` dans `src/appName.ts` pour les écrans).

## L'essayer

```
npm install
npm run build
SHEAPHERD_DEMO=1 npm start -w @sheapherd/server      # terminal 1

cd apps/gardien && npm install && npx expo start     # terminal 2
```

(Windows PowerShell : `$env:SHEAPHERD_DEMO=1; npm start -w @sheapherd/server`.)

En **mode démonstration**, l'identité est validée d'office et deux boutons apparaissent : « Simuler une alerte »
et « Simuler mon arrivée ». Ne jamais activer ce mode sur un serveur public : n'importe qui deviendrait Gardien vérifié.

## Parcours

1. **Inscription** : prénom, identité, formation (5 leçons, 3 questions), charte.
2. **Disponible** : l'app envoie la position toutes les 5 s, seulement dans cet état ou pendant une aide.
3. **Alerte reçue** : zone approximative de 150 m de rayon et temps de marche estimé.
4. **Retenu** : 10 s après la première réponse, le serveur retient le Gardien volontaire le plus proche. Lui seul reçoit
   la position exacte, le prénom et le **mot commun**, affiché aussi chez la personne aidée.
5. **Sur place** (moins de 60 m) : appel au 17, gestes, vidéo, témoin.
6. **Témoignage**, puis **suivi de la récompense**. Aucun versement n'est développé.

## Règles appliquées par le serveur

- **1 alerte par mois civil** (heure de Paris), non cumulable.
- **Plainte obligatoire** après une alerte avant d'en lancer une autre.
- Seules comptent les alertes pour lesquelles un Gardien a été retenu : une alerte sans réponse n'est pas perdue.
- Le 17, le 112 et le 114 ne passent jamais par ces règles.
- Un Gardien qui renonce, ou qui ne donne plus signe pendant 5 min en route, est remplacé.
- Une alerte sans volontaire se ferme après 15 min.

Code : `packages/core/src/guardians.ts` (règles), `apps/server/src/guardians/` (API `/entraide`).

## Alerte depuis Shepherd (test)

L'espace SOS de l'app principale (`apps/mobile/src/guardians`) peut lancer une alerte, marquée **TEST**, toujours sous
les appels au 17, au 112 et au 114. Elle n'apparaît que si le serveur l'ouvre : `SHEAPHERD_DEMO=1`, ou
`SHEAPHERD_TEST_ALERTS=1` pour des essais avec de vrais Gardiens validés par la modération. Fermé par défaut.

L'écran n'annonce un Gardien que si le serveur a répondu depuis moins de 20 s, qu'un Gardien a été **retenu** et qu'il
a donné des nouvelles depuis moins de 60 s. Sinon il dit que personne n'a accepté, ou qu'on ne sait pas, et renvoie
au 17. Règles et tests : `situation.ts`, `test/situation.test.ts`.

Pour essayer : le serveur en démonstration, Shepherd sur un téléphone, l'app des Gardiens sur un autre, à moins de 800 m.
« Recommencer le test à zéro » lève la limite d'une alerte par mois, pour les essais seulement.

## Protection des personnes

- Distances et temps montrés avant la sélection sont calculés depuis la zone approximative, tirée une seule fois :
  répondre depuis plusieurs endroits ne permet pas de retrouver la position exacte.
- La position exacte et les messages sont effacés dès la fin de l'alerte.
- La vidéo reste sur le téléphone. Le serveur reçoit son empreinte SHA-256 et la date : cela permet de vérifier plus tard
  qu'elle n'a pas été modifiée.
- Les coordonnées d'un témoin demandent son accord et ne sont lisibles que par la modération.
- Une vidéo ou un témoin déposé n'est **pas** une preuve tant qu'un modérateur ne l'a pas vérifié.

## Reste à faire avant un vrai lancement

- [ ] Avis d'un avocat (sécurité privée / CNAPS, RGPD) : voir `LEGAL-SECURITE.md`
- [ ] Sortir l'alerte du bouton SOS de son statut de **test**, une fois les points ci-dessous réglés
- [ ] Notifications push : aujourd'hui, l'app doit rester ouverte pour recevoir une alerte
- [ ] Prestataire de vérification d'identité : l'app n'en collecte aucune, les demandes restent en attente
- [ ] Vérification de l'abonnement, et comptes liés à un téléphone (sinon une réinscription contourne la limite)
- [ ] Base de données : tout est en mémoire et disparaît au redémarrage du serveur
- [ ] Formation relue par un professionnel
- [ ] Limitation du nombre de requêtes
