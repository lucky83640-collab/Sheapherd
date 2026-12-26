# Feuille de route

## v0.1 Prototype (fait)
- [x] Score de danger par zone
- [x] Itinéraire sûr (rues fréquentées, caméras, éclairage)
- [x] API : zones, signalements, itinéraires, alertes, récompenses
- [x] App mobile : carte, signalement, SOS, abonnements
- [x] Tests automatiques et intégration continue

## v0.2 Données réelles
- [ ] Base PostgreSQL + PostGIS
- [x] Import OpenStreetMap (rues, éclairage, caméras) pour toute la France, trajets vérifiés
- [ ] Import des données ouvertes de délinquance
- [x] Itinéraire entre deux adresses (géocodage)
- [x] Indications de rue et recalcul du trajet quand on s'en écarte
- [ ] Guidage vocal

## v0.3 Comptes et SOS réel
- [ ] Inscription / connexion
- [ ] Contacts de confiance et partage de trajet en direct
- [ ] Notifications push aux Gardiens dans un rayon donné
- [ ] Vérification d'identité des Gardiens

## v0.4 Abonnement et récompenses
- [ ] Alerte aux Gardiens depuis l'espace SOS, limitée à 1 par mois et par abonnement
- [ ] Paiement de l'abonnement (Stripe Billing, Apple / Google in-app)
- [ ] Fonds de récompenses et versements aux Gardiens (Stripe Connect)
- [ ] Espace modération : vérification des plaintes et des issues d'enquête

## v1.0 Lancement
- [ ] Revue juridique (RGPD, conditions d'utilisation, statut des Gardiens)
- [ ] Publication App Store et Google Play
