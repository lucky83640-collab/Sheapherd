# App des Gardiens

Application séparée (`apps/gardien`) pour les personnes qui offrent leur aide. Même style que l'app principale,
avec une icône sur fond bleu pour ne pas les confondre.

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
- [ ] Envoi de l'alerte depuis le bouton SOS de l'app principale (`POST /entraide/alertes`)
- [ ] Notifications push : aujourd'hui, l'app doit rester ouverte pour recevoir une alerte
- [ ] Prestataire de vérification d'identité : l'app n'en collecte aucune, les demandes restent en attente
- [ ] Vérification de l'abonnement, et comptes liés à un téléphone (sinon une réinscription contourne la limite)
- [ ] Base de données : tout est en mémoire et disparaît au redémarrage du serveur
- [ ] Formation relue par un professionnel
- [ ] Limitation du nombre de requêtes
