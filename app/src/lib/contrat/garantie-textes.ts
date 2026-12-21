/**
 * Plan 22 — phrases de la section GARANTIE et du certificat (annexe A, version 1 du modèle). Texte LÉGAL : ne pas
 * modifier les mots (une modification = nouvelle version du modèle, voir docs/contrat/README.md).
 */
export const GAR = {
  /** GAR_LIGNE — une phrase par ligne de garantie dont dureeMois > 0. */
  ligne: (libelle: string, dureeTexte: string, couverture: string) =>
    `${libelle} : l'Entrepreneur offre une garantie de main-d'œuvre de ${dureeTexte} à compter de la fin des travaux. ${couverture}`.trim(),
  couvertureHardscape: "Cette garantie couvre les affaissements ou défaillances résultant d'une installation inadéquate par EXEMPLE CONSTRUCTION.",
  couvertureDefaut: "Cette garantie couvre les défauts résultant d'une exécution inadéquate par l'Entrepreneur.",
  exclusions: (liste: string) => `La garantie exclut ${liste}.`,
  exclusionsPave: ["le sable polymère"],
  exclusionsBase: ["les matériaux fissurés ou ébréchés (couverts uniquement par la garantie du fabricant)", "les défauts de fabrication", "les dommages causés par d'autres"],
  exclusionsExt: ["les problèmes de drainage hors de la portée des travaux", "les mouvements saisonniers"],
  gelDegel:
    "Les mouvements saisonniers sont normaux dans le climat de la région de Québec en raison des cycles de gel et de dégel et des conditions de sol. La garantie s'applique uniquement lorsqu'un mouvement, un affaissement ou une défaillance est causé par une installation inadéquate. Lorsque les travaux ont été exécutés correctement, selon les règles de l'art, et qu'un mouvement survient tout de même en raison des conditions de sol, de l'eau souterraine ou de facteurs environnementaux hors du contrôle de l'Entrepreneur, ce mouvement n'est pas couvert.",
  delai:
    "Délai d'exécution de la garantie : Les réparations sous garantie approuvées sont planifiées à la discrétion de EXEMPLE CONSTRUCTION. Afin d'optimiser la saison de construction, les travaux sous garantie sont généralement effectués à l'automne ou pendant d'autres périodes plus tranquilles, à moins que l'Entrepreneur ne juge qu'une intervention plus rapide est nécessaire.",
  visites: (n: number) => `Le service sous garantie est limité à un maximum de ${n} visites de retour.`,
  visitesLigne: (libelle: string, n: number) => `${libelle} : maximum de ${n} visites de retour.`,
  aucune: "Aucune garantie conventionnelle n'est offerte pour les présents travaux.",
  legale: "La présente garantie conventionnelle s'ajoute aux garanties légales prévues au Code civil du Québec, sans les limiter.",
  legaleSeule: "Les garanties légales prévues au Code civil du Québec s'appliquent.",
  neuf: "Le cas échéant, le plan de garantie obligatoire des bâtiments résidentiels neufs s'applique également.",
} as const;

export const CERTIFICAT = {
  titre: "CERTIFICAT DE GARANTIE — EXEMPLE CONSTRUCTION",
  enAttente: "À compter de la fin des travaux",
  rappel: (dateSignature: string) =>
    `Rappel : exclusions et conditions selon la section Garantie du contrat signé le ${dateSignature}. Les garanties légales du Code civil du Québec s'appliquent en tout temps.`,
  service: (telephone: string, courriel: string) => `Pour une demande de service sous garantie : ${[telephone, courriel].filter(Boolean).join(" · ")}`,
} as const;
