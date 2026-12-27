# Site de Berger / Shepherd

L'app s'appelle **Berger** en France et **Shepherd** ailleurs : la version française du site dit Berger, l'anglaise Shepherd.

Site de présentation, en français et en anglais. HTML, CSS et JavaScript simples : aucun build, aucune dépendance, aucun
cookie, aucun appel à un service extérieur. Pour le voir, ouvrir `index.html`.

- `index.html` : les textes français. `site.js` : les textes anglais (mêmes clés `data-t`) et les deux cartes.
- `carte.js` : vraies données du centre de Marseille, calculées par le serveur le 27 décembre 2026 : trajets de nuit du
  Vieux-Port à Castellane, lampadaires, caméras, niveaux de vigilance de jour et de nuit. Rues et caméras
  © les contributeurs d'OpenStreetMap (ODbL), mer : IGN BD TOPO, lampadaires et statistiques : Licence Ouverte.
- `villes/` : zones et rues de Paris, Lyon et Toulouse, chargées seulement quand on choisit la ville. Mêmes sources.
- `img/` : captures de l'app et logo.
- `inter.woff2` : police Inter (licence SIL OFL 1.1), hébergée ici pour ne rien demander à Google.

## Avant de le rendre public

- Ajouter les mentions légales (éditeur, hébergeur, contact), obligatoires en France, et une politique de confidentialité.
- Mettre à jour les textes « en développement », « en préparation » et « bientôt » quand cela change.
- Garder les règles du projet : aucune promesse de sécurité, 17 / 112 / 114 toujours visibles, pas de Gardiens ni de
  récompenses présentés comme disponibles.
