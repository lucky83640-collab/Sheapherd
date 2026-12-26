/** Formation courte du Gardien. Contenu à faire relire par un professionnel avant un vrai lancement. */
export const CHARTER_VERSION = "2026-12";

export const CHARTER = [
  "J'appelle le 17 ou le 112 dès qu'il y a un danger.",
  "Je ne poursuis personne, je n'affronte personne et je ne fouille personne.",
  "Je reste avec la personne aidée, si elle le souhaite, dans un lieu éclairé et fréquenté.",
  "Je m'éloigne si je me sens en danger.",
  "Je raconte seulement ce que j'ai vu ou entendu, sans accuser quelqu'un.",
  "Je garde pour moi l'identité et la position des personnes aidées.",
  "Je ne suis pas un agent de sécurité et je ne me présente pas comme tel.",
];

export const LESSONS = [
  { title: "Le 17 d'abord", text: "Appelle le 17 ou le 112 avant toute chose. Si tu ne peux pas parler, envoie un SMS au 114. Donne le lieu, ce qui se passe et le nombre de personnes." },
  { title: "Ta sécurité compte", text: "Observe de loin avant d'approcher. Si la situation est violente ou si tu hésites, reste à distance et attends la police." },
  { title: "Approche en douceur", text: "Dis le mot commun affiché dans l'app. Présente-toi, demande à la personne si elle veut de l'aide, et respecte sa réponse." },
  { title: "Accompagne", text: "Va avec elle vers un lieu éclairé et fréquenté : commerce, arrêt de tram, hall d'hôtel. Reste jusqu'à l'arrivée de la police ou d'un proche." },
  { title: "Témoigne", text: "Note l'heure, le lieu et ce que tu as vu. Ne donne pas ton avis sur le coupable : c'est le travail de la police." },
];

interface Question {
  id: string;
  question: string;
  choices: string[];
  answer: number;
}

const QUESTIONS: Question[] = [
  { id: "q1", question: "Tu arrives et l'agresseur est encore là. Que fais-tu ?", choices: ["Je m'interpose", "Je reste à distance et j'appelle le 17", "Je le suis quand il part"], answer: 1 },
  { id: "q2", question: "Comment la personne sait-elle que c'est bien toi ?", choices: ["Je dis le mot commun", "Je montre ma carte d'identité", "Je crie son nom"], answer: 0 },
  { id: "q3", question: "Que mets-tu dans ton témoignage ?", choices: ["Le nom de celui que je soupçonne", "Ce qu'on m'a raconté", "Seulement ce que j'ai vu ou entendu"], answer: 2 },
];

/** Les réponses justes ne sont jamais envoyées à l'app. */
export const publicQuestions = () => QUESTIONS.map(({ answer: _answer, ...q }) => q);

export const passesTraining = (answers: Record<string, number>) => QUESTIONS.every((q) => answers[q.id] === q.answer);
