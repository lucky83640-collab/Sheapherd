# Tester Sheapherd sur ton téléphone

Il faut ton ordinateur (Windows ou Mac) et ton téléphone **sur le même Wi-Fi**.
L'ordinateur fait tourner le serveur et envoie l'app au téléphone. Compte 10 minutes la première fois.

## 1. Installer (une seule fois)

1. Sur l'ordinateur, installe **Node.js** (version « LTS ») depuis https://nodejs.org.
2. Sur le téléphone, installe **Expo Go** depuis l'App Store ou le Play Store.
3. Récupère le projet : sur la page GitHub du dépôt, choisis la branche, puis **Code → Download ZIP**, et dézippe-le.
   (Ou, si tu as git : `git clone https://github.com/lucky83640-collab/Sheapherd.git`.)

## 2. Lancer le serveur (fenêtre de terminal n° 1)

Ouvre un terminal dans le dossier du projet, puis :

```
npm install
npm run dev:server
```

Laisse cette fenêtre ouverte. Elle affiche « Sheapherd API sur http://localhost:4000 ».

## 3. Lancer l'app (fenêtre de terminal n° 2)

```
cd apps/mobile
npm install
npx expo start
```

Un **QR code** s'affiche.

## 4. Ouvrir sur le téléphone

- **iPhone** : ouvre l'appareil photo et vise le QR code, puis touche le lien Expo Go.
- **Android** : ouvre Expo Go et touche « Scan QR code ».

L'app demande ta position : accepte pour voir le point bleu.
Les niveaux de vigilance s'affichent quand tu zoomes sur Marseille. Si tu n'es pas à Marseille, fais glisser la carte jusqu'au Vieux-Port.

## Si ça ne marche pas

| Ce que tu vois | Quoi faire |
|---|---|
| Expo Go dit que le projet utilise une autre version du SDK | Dis-le à Claude en donnant la version affichée : il faut ajuster une ligne. |
| « Erreur » ou « Network request failed » en bas de la carte | Vérifie que la fenêtre n° 1 tourne toujours et que le téléphone est sur le même Wi-Fi. Sur Windows, accepte la demande du pare-feu pour Node.js. |
| Le QR code ne s'ouvre pas | Dans la fenêtre n° 2, appuie sur `s` puis réessaie, ou tape l'adresse `exp://…` affichée dans Expo Go. |
| La carte reste vide sur Android | Ferme et rouvre Expo Go. |

`npx expo start --tunnel` ne suffit pas ici : il passe l'app, mais pas le serveur, qui doit rester joignable sur le Wi-Fi.
