import { APP_NAME } from "./appName";

/** Ce que l'app fait de la position. Un seul texte, pour la demande d'accord et la page Réglages. */
export const LOCATION_PRIVACY =
  `${APP_NAME} utilise ta position pendant que l'app est ouverte, pour te montrer les zones autour de toi, et dans le widget si tu l'ajoutes. Notre serveur reçoit seulement la zone affichée sur la carte, ton point de départ quand tu demandes un trajet et ta position si tu t'en écartes, pour le recalculer. Il ne les enregistre pas. Quand tu cherches une adresse, ta position est aussi envoyée au service d'adresses de l'IGN, pour proposer d'abord les lieux proches. Un signalement envoie aussi ta position. Si tu actives la mise à jour du widget, ta dernière position est gardée sur ton téléphone, même app fermée.`;
