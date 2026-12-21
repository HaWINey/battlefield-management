/**
 * Outils du petit serveur MCP de l'agent des messages privés (ChatbotX → /api/chatbot/rdv) et synchro de leur
 * description dans ChatbotX : ChatbotX GARDE EN CACHE les descriptions (aiMcpServer.availableTools) et ne relit pas
 * tools/list ; changer l'objectif de l'IA (Réglages → Disponibilités) pousse donc la nouvelle liste par son API.
 */
import { journal } from "@/lib/journal";
import { cbx } from "@/lib/mcp/outils-chatbot";
import { consigneAgentDm, type ObjectifIa } from "@/lib/ia-leads/objectif";

const CHAMPS_QUALIFICATION = {
  prenom: { type: "string", description: "Prénom du client." },
  nom: { type: "string", description: "Nom de famille (si donné)." },
  telephone: { type: "string", description: "Téléphone du client, 10 chiffres." },
  courriel: { type: "string", description: "Courriel (si donné)." },
  type_projet: { type: "string", description: "Cuisine, salle de bain, terrassement / pavé uni, ou autre (préciser)." },
  ville: { type: "string", description: "Ville ou secteur des travaux." },
  adresse: { type: "string", description: "Adresse des travaux (utile pour une visite ; vide si le client ne l'a pas donnée)." },
  details: { type: "string", description: "Résumé du projet dans les mots du client." },
  echeancier: { type: "string", description: "Quand le client veut faire les travaux." },
  proprietaire: { type: "string", description: "« oui » ou « non » : le client est-il propriétaire ?" },
  canal: { type: "string", description: "« messenger » ou « instagram »." },
} as const;

/** Outils ; la consigne de l'objectif (Réglages → Disponibilités) est relue à chaque message (ChatbotX relit la liste). */
export const outils = (objectif: ObjectifIa) => {
  // Objectif « appel » = strict (2026-11-27) : la visite disparaît des outils (et le serveur la refuse quand même).
  const appelSeulement = objectif === "appel";
  const types = appelSeulement ? ["appel"] : ["visite", "appel"];
  return [
  {
    name: "creneaux_disponibles",
    description:
      `${consigneAgentDm(objectif)} Retourne des créneaux libres au calendrier de Exemple (semaine, soir et fin de semaine, jusqu'à 6 mois d'avance). À appeler AVANT de proposer une date, et DE NOUVEAU dès que le client donne ou change ses disponibilités (jour, moment, date de départ) : passe-les dans jours / moments / a_partir_du, l'outil cherche selon ces préférences. ${appelSeulement ? "type = « appel » (appel téléphonique, 15 min) : c'est le seul type réservable." : "type = « visite » (visite à domicile pour la soumission, 30 min) ou « appel » (appel téléphonique, 15 min)."} Ne propose au client QUE les créneaux retournés et ne lui dis jamais qu'un jour ou un moment est impossible sans avoir appelé l'outil avec cette préférence.`,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: types },
        jours: { type: "array", items: { type: "string" }, description: "Jours voulus par le client : « lundi » … « dimanche », ou « semaine » / « fin de semaine ». Vide = tous." },
        moments: { type: "array", items: { type: "string" }, description: "Moments voulus : « matin », « apres-midi », « soir » (fin de journée), « midi » (heure du dîner). Vide = tous." },
        a_partir_du: { type: "string", description: "Première date acceptable, AAAA-MM-JJ (ex. « après le 27 novembre » → 2026-11-28 ; « semaine du 6 décembre » → la date du lundi de cette semaine). Calcule-la avec la date du jour." },
      },
      required: ["type"],
    },
  },
  {
    name: "reserver_rdv",
    description:
      `Réserve pour vrai un créneau au calendrier (${appelSeulement ? "appel téléphonique seulement, jamais de visite" : "visite ou appel"}) et crée la fiche du client. C'est le SEUL moyen de réserver : sans une réponse ok de cet outil, aucun rendez-vous n'existe et tu ne dois rien confirmer au client. À appeler dès que le client a choisi un créneau proposé et que tu as son prénom, son téléphone, le type de projet et la ville. Prénom, téléphone et courriel du formulaire Facebook sont déjà connus : utilise-les sans les redemander. L'adresse est utile pour une visite (demande-la une fois) mais pas obligatoire : si le client ne veut pas la donner, réserve quand même, l'équipe la confirmera.`,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: types },
        creneau: { type: "string", description: "Le créneau choisi par le client : recopie son texte exact tel que retourné par creneaux_disponibles, ex. « mardi 10 novembre à 14 h 30 »." },
        ...CHAMPS_QUALIFICATION,
      },
      required: ["type", "creneau", "prenom", "telephone", "type_projet", "ville"],
    },
  },
  {
    name: "annuler_rdv",
    description:
      "Annule pour vrai le rendez-vous du client (CRM, agenda, rappels) et prévient l'équipe. À appeler DÈS que le client annule, ne peut plus venir ou veut remettre le rendez-vous à plus tard. C'est le SEUL moyen d'annuler : ne dis jamais au client que tu annules ou que tu « transmets à l'équipe » sans avoir reçu une réponse ok de cet outil. S'il veut changer pour une autre date proche : appelle cet outil, puis creneaux_disponibles et reserver_rdv pour le nouveau créneau. Le téléphone du formulaire Facebook est déjà connu : utilise-le sans le redemander.",
    inputSchema: {
      type: "object",
      properties: {
        prenom: CHAMPS_QUALIFICATION.prenom,
        telephone: CHAMPS_QUALIFICATION.telephone,
        raison: { type: "string", description: "Pourquoi le client annule, dans ses mots (ex. « mon conjoint trouve que c'est trop tôt, on veut attendre quelques mois »)." },
        recontacter_le: { type: "string", description: "Si le client veut être recontacté plus tard : date AAAA-MM-JJ calculée avec la date du jour (« dans quelques mois » → environ 3 mois, « au printemps » → 1er avril). Vide s'il ne veut pas être recontacté." },
        canal: CHAMPS_QUALIFICATION.canal,
      },
      required: ["telephone", "raison"],
    },
  },
  {
    name: "enregistrer_demande",
    description:
      "Transmet à l'équipe la demande d'un client intéressé qui ne veut pas choisir de créneau maintenant (l'équipe le rappelle en 24 h ouvrables). Qualification complète requise.",
    inputSchema: {
      type: "object",
      properties: { ...CHAMPS_QUALIFICATION },
      required: ["prenom", "telephone", "type_projet", "ville"],
    },
  },
];
};


interface ServeurMcpCbx {
  id: string;
  name: string;
  url: string;
  selectedTools?: string[];
  availableTools?: Record<string, unknown>;
}

/**
 * Met à jour les descriptions des outils dans ChatbotX (serveur dont l'adresse finit par /api/chatbot/rdv).
 * Retourne false sans rien casser si ChatbotX n'est pas branché ou si le jeton de l'outil manque.
 */
export async function synchroniserOutilsChatbotX(objectif: ObjectifIa): Promise<boolean> {
  const jeton = process.env.CHATBOT_RDV_TOKEN;
  if (!jeton) return false;
  try {
    const liste = await cbx<{ data?: ServeurMcpCbx[] } | ServeurMcpCbx[]>("/v1/ai-mcp-servers");
    const serveurs = Array.isArray(liste) ? liste : (liste?.data ?? []);
    const serveur = serveurs.find((x) => /\/api\/chatbot\/rdv\/?$/.test(x.url));
    if (!serveur) return false;
    const liste2 = outils(objectif);
    await cbx(`/v1/ai-mcp-servers/${serveur.id}`, {
      method: "PUT",
      body: {
        name: serveur.name,
        url: serveur.url,
        auth: { type: "token", token: jeton },
        availableTools: Object.fromEntries(liste2.map((t) => [t.name, { description: t.description, inputSchema: t.inputSchema }])),
        // Outil NOUVEAU (absent de la liste en cache, ex. annuler_rdv le 2026-11-24) : ajouté à la sélection, sinon ChatbotX
        // ne l'offre pas ; un outil connu et désélectionné le reste.
        selectedTools: serveur.selectedTools?.length
          ? [...new Set([...serveur.selectedTools, ...liste2.map((t) => t.name).filter((n) => !(n in (serveur.availableTools ?? {})))])]
          : liste2.map((t) => t.name),
      },
    });
    return true;
  } catch (e) {
    journal.warn("[chatbot-rdv] synchro des outils dans ChatbotX échouée", e);
    return false;
  }
}
