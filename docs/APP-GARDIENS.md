# App des Gardiens

Application séparée (`apps/gardien`) pour les personnes qui offrent leur aide. Même style que l'app principale,
avec exactement le même logo, sur fond bleu pour ne pas les confondre (source : `apps/mobile/assets/logo/icone.svg`).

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

1. **Inscription** : prénom, date de naissance, identité, formation (5 leçons, 3 questions), charte.
2. **Disponible** : app ouverte, la position part toutes les 5 s. App fermée, elle part
   au plus une fois par minute s'il a bougé de 40 m, sinon toutes les 5 min. En pause, rien n'est envoyé.
3. **Alerte reçue** : zone approximative de 150 m de rayon.
4. **Retenu** : 10 s après la première réponse, le serveur retient le Gardien volontaire le plus proche. Lui seul reçoit
   la position exacte, le prénom et le **mot commun**, affiché aussi chez la personne aidée.
5. **Sur place** (moins de 60 m) : appel au 17, gestes, vidéo, témoin.
6. **Témoignage**, puis **suivi de la récompense**. Aucun versement n'est développé.

## Règles appliquées par le serveur

- **18 ans minimum** pour devenir Gardien, sans maximum (`GUARDIAN_MIN_AGE`). La date de naissance sert au calcul et n'est pas
  enregistrée : le serveur garde « déclaré », puis « vérifié » quand la pièce d'identité le confirme. Un refus ne laisse aucune
  trace. Un Gardien inscrit avant cette règle est en pause jusqu'à ce qu'il donne sa date. Avant le contrôle d'identité,
  l'âge reste une déclaration : quelqu'un peut mentir.
- **Abonnement** nécessaire pour alerter les Gardiens. Aujourd'hui, seul un abonnement de test gratuit existe.
- **1 alerte par mois civil** (heure de Paris), non cumulable.
- **Plainte obligatoire** après une alerte avant d'en lancer une autre.
- Seules comptent les alertes pour lesquelles un Gardien a été retenu : une alerte sans réponse n'est pas perdue.
- Le 17, le 112 et le 114 ne passent jamais par ces règles.
- Un Gardien qui renonce, ou qui ne donne plus signe pendant 2 min en route, est remplacé. La personne lit « Le Gardien ne vient plus ».
- Les **3 Gardiens disponibles les plus proches**, à moins de 500 m, sont contactés. Si l'un refuse, le suivant l'est tout de
  suite. Sans réponse après 1 minute, les suivants le sont aussi ; les premiers peuvent encore accepter. Jamais au-delà de 500 m.
  Chaque Gardien peut se limiter à 200 m ou 300 m. Tout se change au même endroit : `ALERT_RADIUS_METERS`, `CONTACT_COUNT`,
  `CONTACT_WAIT_MS`.
- Un Gardien injoignable (ni notification, ni app ouverte depuis 30 s) n'occupe pas une des 3 places. Il voit l'alerte s'il
  rouvre son app.
- La distance se mesure entre les deux vraies positions, avec une marge égale à l'imprécision du GPS, 50 m au plus.
- Si personne n'accepte dans la minute, qu'il y ait un Gardien à portée ou non, la personne le lit et est renvoyée au 17 et au 112.
- Une alerte sans volontaire se ferme après 15 min.

Code : `packages/core/src/guardians.ts` (règles), `apps/server/src/guardians/` (API `/entraide`).

## Notifications

Le serveur prévient une fois chaque Gardien contacté, puis dit qui est retenu, qui ne l'est pas,
quand un message arrive et quand l'alerte s'arrête. Le texte ne contient ni prénom, ni lieu, et commence par « TEST ».
L'envoi passe par le service d'Expo, qui remet la notification à Apple ou à Google.

L'app n'écrit « Tu seras prévenu même app fermée » que si les notifications et la position « Toujours » sont autorisées,
et si le serveur a enregistré le téléphone. Sinon elle demande de garder l'app ouverte.

Pour les activer :

1. Créer un projet sur expo.dev et écrire son identifiant dans `apps/gardien/app.json` : `extra.eas.projectId`.
2. Déposer dans ce projet la clé de notification (APNs) du compte Apple Developer payant (`npx eas-cli credentials`).
   Pour Android, la clé Firebase (FCM V1).
3. Compiler l'app avec la capacité « Push Notifications » et « Time Sensitive Notifications » pour `app.sheapherd.gardien`.
   Expo Go ne suffit pas.
4. Lancer le serveur avec `SHEAPHERD_PUSH=expo`.

Essai avec un seul téléphone, en démonstration : « Dans 15 s, app fermée », puis verrouiller le téléphone.

Limites : si le Gardien ferme complètement l'app en la balayant, elle n'envoie plus sa position. Après 30 min, le serveur
l'efface et lui dit de rouvrir l'app. Une notification peut aussi arriver en retard ou jamais : ce n'est pas une garantie.

**Vie privée** : à cette échelle, une position arrondie ne suffit pas. Le Gardien l'accepte avant (texte dans l'app, puis autorisation
« Toujours »). Le serveur garde seulement la dernière position, sans historique, et l'efface à la pause ou après 30 min.
**Batterie** : le GPS reste actif tant que le Gardien est disponible. L'effet réel reste à mesurer sur un téléphone.

## Enregistrement

Sans réglage, tout reste en mémoire. Avec `SHEAPHERD_DATA_FILE` et `SHEAPHERD_DATA_KEY`, les comptes, abonnements et alertes
sont écrits dans un fichier SQLite, chaque ligne chiffrée (AES-256-GCM), avant de répondre à l'app. Node 22.13 minimum.

- Créer la clé avec `openssl rand -hex 32` et la garder ailleurs que le fichier. Perdue, les données sont illisibles.
- Un seul serveur à la fois sur ce fichier. Au-delà de quelques milliers de comptes, passer à PostgreSQL.
- Une alerte sans Gardien est effacée après 62 jours. Les durées de conservation des autres restent à fixer avec un avocat.

## Abonnement

`POST /entraide/abonnement` n'accepte que `test`, et seulement si les alertes de test sont ouvertes. `apple` et `google`
répondent « pas encore disponible » : le serveur devra vérifier l'achat auprès du magasin avant de l'enregistrer.
Un abonnement arrêté reste valable jusqu'à la fin du mois commencé.

## Alerte depuis Shepherd (test)

L'espace SOS de l'app principale (`apps/mobile/src/guardians`) peut lancer une alerte, marquée **TEST**, toujours sous
les appels au 17, au 112 et au 114. Elle n'apparaît que si le serveur l'ouvre : `SHEAPHERD_DEMO=1`, ou
`SHEAPHERD_TEST_ALERTS=1` avec `SHEAPHERD_TEST_CODE` pour des essais avec de vrais Gardiens validés par la modération.
Fermé par défaut, et fermé aussi si le code manque ou fait moins de 12 caractères.

L'écran n'annonce un Gardien que si le serveur a répondu depuis moins de 20 s, qu'un Gardien a été **retenu** et qu'il
a donné des nouvelles depuis moins de 60 s. Sinon il dit que personne n'a accepté, ou qu'on ne sait pas, et renvoie
au 17. Règles et tests : `situation.ts`, `test/situation.test.ts`.

Pour essayer : le serveur en démonstration, Shepherd sur un téléphone, l'app des Gardiens sur un autre, à moins de 500 m.
Dans Shepherd, activer d'abord l'abonnement de test, dans l'espace SOS.
« Recommencer le test à zéro » lève la limite d'une alerte par mois, pour les essais seulement.

## Quand quelque chose se passe mal

Aucun réseau ne garantit qu'une alerte arrive. La règle est donc : réessayer, et ne jamais laisser croire qu'elle est partie.

| Panne | Ce qui se passe |
| --- | --- |
| Pas de réseau, serveur muet | L'app réessaie après 1, 2, 3 puis toutes les 5 s, 15 min au plus, et affiche « Alerte pas confirmée » avec le 17. |
| La réponse se perd | Chaque demande a un numéro (`requestId`) : l'envoyer dix fois ne crée qu'une alerte. |
| Annulée sans réponse | L'app insiste jusqu'à ce que le serveur confirme l'annulation. Une demande annulée n'est plus acceptée. |
| Écran verrouillé, app en arrière-plan | La position continue de partir jusqu'à la fin de l'alerte (`tracking.ts`). |
| App fermée de force | Le Gardien lit l'âge de la dernière position reçue. À la réouverture, l'alerte reprend. |
| GPS muet | Dernière position connue (5 min et 200 m au plus), corrigée dès que possible. Sinon, l'app dit que rien n'est parti. |
| Serveur relancé | Les alertes reprennent. Le temps de panne n'est pas compté comme un silence du Gardien. Après 15 min, l'alerte est fermée. |
| Envoi des notifications en panne | 5 essais en 30 s environ, puis les Gardiens suivants. |

Si Internet manque, le SMS au 114 s'ouvre déjà rempli avec la position : il passe par le réseau téléphonique.

Tests : `apps/server/test/sos.test.ts`, `apps/mobile/test/send.test.ts`, `apps/mobile/test/situation.test.ts`.

## Ouvrir les essais sur le serveur en ligne

Shepherd et Shepherd Gardien doivent utiliser **le même serveur**, sinon les alertes n'arrivent à personne.

1. Déployer cette version, avec `SHEAPHERD_TEST_ALERTS=1`, `SHEAPHERD_TEST_CODE` (`openssl rand -hex 8`), `SHEAPHERD_DATA_FILE`,
   `SHEAPHERD_DATA_KEY` et `SHEAPHERD_MODERATION_TOKEN`. Jamais `SHEAPHERD_DEMO`.
2. Laisser passer `/entraide/` dans Caddy, sauf `/entraide/moderation`, fermé depuis Internet. `/incidents` reste fermé.
3. Installer les deux apps avec l'adresse de ce serveur, puis donner le code aux seules personnes prévenues de l'essai.
4. Valider chaque Gardien avec le jeton de modération, en SSH sur le serveur (`http://localhost:4000/entraide/moderation`).

## Protection des personnes

- **Personne ne voit la position d'un Gardien** (règle d'Antoine, 27 déc. 2026), ni les abonnés, ni les autres Gardiens, même
  après son accord. La personne aidée reçoit son prénom, un temps d'arrivée en minutes entières rafraîchi une fois par minute,
  et « près de toi » à moins de 60 m. Elle ne sait pas combien de Gardiens ont été prévenus.
- Avant la sélection, le Gardien ne voit que la zone approximative, tirée une seule fois.
- Le contrôle de distance utilise la vraie position. Pour qu'on ne puisse pas la retrouver en essayant beaucoup d'endroits,
  un Gardien écarté n'est contrôlé à nouveau que s'il a bougé de 40 m, 12 fois au plus par alerte
  à moins de 800 m de la zone.
- La position exacte, la zone approximative et les messages sont effacés dès la fin de l'alerte.
- La vidéo reste sur le téléphone. Le serveur reçoit son empreinte SHA-256 et la date : cela permet de vérifier plus tard
  qu'elle n'a pas été modifiée.
- Les coordonnées d'un témoin demandent son accord et ne sont lisibles que par la modération.
- Une vidéo ou un témoin déposé n'est **pas** une preuve tant qu'un modérateur ne l'a pas vérifié.

## Reste à faire avant un vrai lancement

- [ ] Avis d'un avocat (sécurité privée / CNAPS, RGPD) : voir `LEGAL-SECURITE.md`
- [ ] Sortir l'alerte du bouton SOS de son statut de **test**, une fois les points ci-dessous réglés
- [ ] Notifications : compte Expo, clé Apple, puis essai sur de vrais téléphones
- [ ] Prestataire de vérification d'identité : l'app n'en collecte aucune, les demandes restent en attente. Il doit aussi confirmer l'âge (`adult`)
- [ ] Vérification des achats Apple et Google, et comptes liés à un téléphone (sinon une réinscription contourne la limite)
- [ ] Serveur en ligne en HTTPS, avec sauvegarde du fichier de données et clé gardée à part
- [ ] Formation relue par un professionnel
- [ ] Limitation du nombre de requêtes (seuls les codes d'essai faux sont limités : 20 en 10 min)
- [ ] Essai de l'écran verrouillé sur un vrai iPhone
