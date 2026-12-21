/**
 * Pont MCP — module Conversations (app/(app)/conversations/actions.ts, components/fil-social/actions.ts).
 * Voir modules/leads.ts pour le modèle.
 *  - texto et courriel au lead : SORTANT (approbation de l'admin). Conventions du CRM : JAMAIS de prix (refusé ici avant
 *    même l'approbation, comme repondreSocial), message signé « Exemple ».
 *  - bot ChatbotX par conversation : couper = interne ; remettre en marche = sortant (l'IA répondra au client).
 *  - lectures : liste des conversations SMS / courriel récentes, fil d'un lead, boîte « À répondre » (L4-06).
 *  - « Traité » d'un fil de la boîte (L4-06) : interne, rien n'est envoyé.
 *  - garde d'envoi (L1-01) : désabonnements par numéro / adresse (lister, ajouter, réabonner = sortant), mode
 *    observation / bloquant de la garde.
 */
import { annulerEnvoiPlanifieAction, planifierEnvoiLeadAction, sendLeadEmail, sendLeadMessage } from "@/app/(app)/conversations/actions";
import { envoisPlanifies } from "@/lib/conversations/envoi-lead";
import { basculerBotConversation, repondreConversationSociale } from "@/components/fil-social/actions";
import { contientUnPrix } from "@/lib/envoi/prix";
import { desabonnerAdresse, desabonnerNumero, listerDesabonnements, reabonner } from "@/lib/envoi/desabonnements";
import { ecrireModeGarde, modeGarde } from "@/lib/envoi/garde";
import { prismaOrg } from "@/lib/organisation/db";
import { marquerTraite } from "@/app/(app)/messages/actions";
import { lireBoite } from "@/lib/messages/boite";
import { lireAutresCanaux } from "@/lib/messages/autres-canaux";
import { CANAUX as CANAUX_BOITE, CANAUX_AUTRES, VUES as VUES_BOITE, lireFiltres } from "@/lib/messages/boite-logique";
import { S, exigerRole, nombre, str, type ActionMcp } from "../types";

const REFUS_PRIX = { ok: false, error: "Refusé : jamais de prix dans un texto ou un courriel (convention du CRM)." };
const PLANIFIER = "`envoyerLe` facultatif (AAAA-MM-JJTHH:MM, heure de Québec) : l'envoi est PLANIFIÉ à cette heure au lieu de partir tout de suite (au plus 6 mois d'avance ; annulable par conversations.annulerEnvoiPlanifie ; liste : conversations.envoisPlanifies).";
const ENVOYER_LE = S.texte("Date et heure d'envoi AAAA-MM-JJTHH:MM, heure de Québec (absent = tout de suite)");
const CONVENTIONS = "Conventions : JAMAIS de prix (refusé automatiquement), ton chaleureux, vouvoiement, signé « Exemple » (à écrire à la fin du texte, rien n'est ajouté). Garde d'envoi : un numéro désabonné (STOP, sur n'importe lequel de ses dossiers) ne reçoit plus de texto, une adresse désabonnée plus de courriel (liste : desabonnements.lister) ; en mode bloquant l'envoi est refusé avec la raison.";
const CANAUX = ["SMS", "COURRIEL"] as const;
const canalDe = (v: unknown): "SMS" | "COURRIEL" | null => (str(v) === "SMS" ? "SMS" : str(v) === "COURRIEL" ? "COURRIEL" : null);

export const ACTIONS_CONVERSATIONS: ActionMcp[] = [
  {
    nom: "conversations.sendLeadMessage",
    module: "conversations",
    outil: "texto_lead",
    categorie: "sortant",
    description: `Envoie un TEXTO (SMS) au lead, dans sa conversation existante ou une nouvelle (son téléphone), puis le journalise dans le fil, met à jour le dernier contact et ferme le brouillon IA « ✍️ » ouvert. ${PLANIFIER} Texto planifié : entre 8 h et 20 h seulement. Envoi immédiat après 20 h ou avant 8 h (heure de Québec) : il part quand même, avec un avertissement dans le résultat ; préfère envoyerLe le matin. ${CONVENTIONS}`,
    schema: { type: "object", properties: { leadId: S.id("Lead"), texte: S.texte("Texte exact du texto (pas de prix, signé « Exemple »)"), envoyerLe: ENVOYER_LE }, required: ["leadId", "texte"] },
    appeler: (a) =>
      contientUnPrix(str(a.texte))
        ? Promise.resolve(REFUS_PRIX)
        : str(a.envoyerLe)
          ? planifierEnvoiLeadAction(str(a.leadId), { canal: "SMS", texte: str(a.texte), quand: str(a.envoyerLe) })
          : sendLeadMessage(str(a.leadId), str(a.texte)),
  },
  {
    nom: "conversations.sendLeadEmail",
    module: "conversations",
    outil: "courriel_lead",
    categorie: "sortant",
    description: `Envoie un COURRIEL ordinaire (non brandé) au contact principal du lead depuis la boîte de l'entreprise, puis le journalise dans le fil. ${PLANIFIER} ${CONVENTIONS}`,
    schema: {
      type: "object",
      properties: { leadId: S.id("Lead"), objet: S.texte("Objet du courriel"), texte: S.texte("Corps du courriel en texte (pas de prix, signé « Exemple »)"), envoyerLe: ENVOYER_LE },
      required: ["leadId", "objet", "texte"],
    },
    appeler: (a) =>
      contientUnPrix(`${str(a.objet)} ${str(a.texte)}`)
        ? Promise.resolve(REFUS_PRIX)
        : str(a.envoyerLe)
          ? planifierEnvoiLeadAction(str(a.leadId), { canal: "COURRIEL", objet: str(a.objet), texte: str(a.texte), quand: str(a.envoyerLe) })
          : sendLeadEmail(str(a.leadId), str(a.objet), str(a.texte)),
  },
  {
    nom: "conversations.planifierEnvoi",
    module: "conversations",
    categorie: "sortant",
    description: `Planifie un texto (canal SMS) ou un courriel (canal COURRIEL, objet requis) au lead pour plus tard (même effet que texto_lead / courriel_lead avec envoyerLe). ${PLANIFIER} ${CONVENTIONS}`,
    schema: {
      type: "object",
      properties: { leadId: S.id("Lead"), canal: S.choix(["SMS", "COURRIEL"], "Texto ou courriel"), objet: S.texte("Objet (courriel)"), texte: S.texte("Texte exact (pas de prix, signé « Exemple »)"), envoyerLe: ENVOYER_LE },
      required: ["leadId", "canal", "texte", "envoyerLe"],
    },
    appeler: (a) =>
      contientUnPrix(`${str(a.objet)} ${str(a.texte)}`)
        ? Promise.resolve(REFUS_PRIX)
        : planifierEnvoiLeadAction(str(a.leadId), { canal: str(a.canal) === "COURRIEL" ? "COURRIEL" : "SMS", objet: str(a.objet) || null, texte: str(a.texte), quand: str(a.envoyerLe) }),
  },
  {
    nom: "conversations.annulerEnvoiPlanifie",
    module: "conversations",
    categorie: "interne",
    description: "Annule un texto ou un courriel planifié qui n'est pas encore parti (id de conversations.envoisPlanifies). Rien n'est envoyé.",
    schema: { type: "object", properties: { id: S.id("Envoi planifié") }, required: ["id"] },
    appeler: (a) => annulerEnvoiPlanifieAction(str(a.id)),
  },
  {
    nom: "conversations.envoisPlanifies",
    module: "conversations",
    categorie: "lecture",
    description: "Textos et courriels planifiés en attente (d'un lead, ou tous) : id, canal, objet, texte, date d'envoi (UTC), qui l'a planifié.",
    schema: { type: "object", properties: { leadId: S.id("Lead (facultatif)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      return envoisPlanifies(str(a.leadId) || undefined);
    },
  },
  {
    nom: "chatbot.repondre",
    module: "conversations",
    categorie: "sortant",
    description:
      "Répond à un client dans une conversation Messenger ou Instagram (ChatbotX) depuis la fiche, dans le canal (inbox) choisi. Prix refusés, signature « Exemple » ajoutée si absente, 1000 caractères max ; Meta n'accepte un message libre que dans les 24 h suivant le dernier message du client.",
    schema: {
      type: "object",
      properties: {
        conversationId: S.id("Id numérique de la conversation ChatbotX (chatbot_conversations)"),
        inboxId: S.id("Id numérique du canal (inbox) Messenger ou Instagram (chatbot_canaux)"),
        texte: S.texte("Texte de la réponse (pas de prix)"),
      },
      required: ["conversationId", "inboxId", "texte"],
    },
    appeler: (a) => repondreConversationSociale(str(a.conversationId), str(a.inboxId), str(a.texte), ""),
  },
  {
    nom: "chatbot.basculerBot",
    module: "conversations",
    categorie: "interne",
    description: "COUPE le bot ChatbotX dans une conversation Messenger/Instagram (un humain prend le relais, le bot ne répond plus à ce client). Pour le remettre : conversations.activerBot.",
    schema: { type: "object", properties: { conversationId: S.id("Id numérique de la conversation ChatbotX") }, required: ["conversationId"] },
    appeler: (a) => basculerBotConversation(str(a.conversationId), false, ""),
  },
  {
    nom: "conversations.activerBot",
    module: "conversations",
    categorie: "sortant",
    description: "REMET le bot ChatbotX en marche dans une conversation Messenger/Instagram : l'IA répondra de nouveau elle-même au client.",
    schema: { type: "object", properties: { conversationId: S.id("Id numérique de la conversation ChatbotX") }, required: ["conversationId"] },
    appeler: (a) => basculerBotConversation(str(a.conversationId), true, ""),
  },

  // ── Garde d'envoi (L1-01) ─────────────────────────────────────────────────
  {
    nom: "desabonnements.lister",
    module: "conversations",
    categorie: "lecture",
    description:
      "Désabonnements de l'entreprise (garde d'envoi) : canal (SMS = numéro, COURRIEL = adresse), valeur MASQUÉE (4 derniers chiffres, 1re lettre de l'adresse), source (« mot : stop », « Twilio 21610 », « demande verbale (MCP) », « reprise … »), date, lead / client liés, date de réabonnement. " +
      "Règle de réception : un texto ENTIER « STOP », « Arrêt », « Unsubscribe »… ou une phrase explicite (« arrêtez de m'écrire ») désabonne le NUMÉRO (tous ses dossiers, relances automatiques texto et courriel annulées) ; un « stop » perdu dans une phrase crée une tâche « Possible désabonnement : confirmer » ; « START » réabonne. " +
      "Un numéro désabonné ne reçoit plus aucun texto (sauf l'adieu) ; une adresse désabonnée ne reçoit plus que les courriels liés à une transaction (soumission, facture, RDV…).",
    schema: {
      type: "object",
      properties: {
        canal: S.choix(CANAUX, "Filtrer par canal (facultatif)"),
        inclureRetires: S.bool("Inclure les réabonnés (défaut : non)"),
        limite: S.nombre("Nombre de lignes (défaut 100, max 500)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return listerDesabonnements({ canal: canalDe(a.canal) ?? undefined, inclureRetires: a.inclureRetires === true, limite: nombre(a.limite) });
    },
  },
  {
    nom: "desabonnements.ajouter",
    module: "conversations",
    categorie: "interne",
    description:
      "Désabonne un NUMÉRO (canal SMS : plus aucun texto à ce numéro, tous ses leads passent « opt-out », relances automatiques annulées) ou une ADRESSE (canal COURRIEL : plus de courriel sauf transactionnel), à la demande du client (ex. demande verbale au téléphone). Rien n'est envoyé au client. Les numéros de l'équipe ne sont jamais inscrits.",
    schema: {
      type: "object",
      properties: {
        canal: S.choix(CANAUX, "SMS (numéro) ou COURRIEL (adresse)"),
        valeur: S.texte("Numéro de téléphone ou adresse courriel"),
        motif: S.texte("Pourquoi (ex. « demandé au téléphone le 16 déc. »)"),
        leadId: S.id("Lead lié (facultatif)"),
      },
      required: ["canal", "valeur"],
    },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const canal = canalDe(a.canal);
      if (!canal) return { ok: false, error: "canal : SMS ou COURRIEL." };
      const origine = { source: `demande verbale (MCP)${str(a.motif) ? ` : ${str(a.motif)}` : ""}`, leadId: str(a.leadId) || null, creeParId: user.id };
      const r = canal === "SMS" ? await desabonnerNumero(str(a.valeur), origine) : await desabonnerAdresse(str(a.valeur), origine);
      if (r.issue === "invalide") return { ok: false, error: canal === "SMS" ? "Numéro invalide (10 chiffres attendus)." : "Adresse courriel invalide." };
      if (r.issue === "interne") return { ok: false, error: "Numéro ou adresse de l'équipe : jamais désabonné." };
      return { ok: true, ...r };
    },
  },
  {
    nom: "desabonnements.reabonner",
    module: "conversations",
    categorie: "sortant",
    description:
      "RÉABONNE un numéro (canal SMS) ou une adresse (canal COURRIEL) désabonné : l'entreprise pourra de nouveau lui écrire (approbation de l'admin). SMS : « opt-out » levé sur ses leads, qui passent en reprise humaine (aucune relance automatique ne repart seule). À faire seulement si le client l'a demandé.",
    schema: {
      type: "object",
      properties: { canal: S.choix(CANAUX, "SMS (numéro) ou COURRIEL (adresse)"), valeur: S.texte("Numéro de téléphone ou adresse courriel") },
      required: ["canal", "valeur"],
    },
    appeler: async (a) => {
      const user = await exigerRole("SUPERADMIN", "ADMIN");
      const canal = canalDe(a.canal);
      if (!canal) return { ok: false, error: "canal : SMS ou COURRIEL." };
      const r = await reabonner(canal, str(a.valeur), { source: "réabonnement (MCP)", parId: user.id });
      if (!r.ligneRetiree && !r.leadsReabonnes) return { ok: false, error: "Ce numéro / cette adresse n'était pas désabonné." };
      return { ok: true, ...r };
    },
  },
  {
    nom: "envoi.gardeMode",
    module: "conversations",
    categorie: "interne",
    description:
      "Lit ou change le mode de la GARDE D'ENVOI de l'entreprise (désabonnements, jamais de prix, lead archivé) : « observation » (rien n'est bloqué, le journal du serveur note « [garde-envoi] aurait refusé … ») ou « bloquant » (l'envoi est refusé avec sa raison). Défaut tant que rien n'est réglé : « bloquant » pour toute entreprise, sauf l'organisation opératrice (« observation »). Sans `mode` : lecture seulement. Effet immédiat, sans redéploiement.",
    schema: { type: "object", properties: { mode: S.choix(["observation", "bloquant"], "Nouveau mode (absent = lire le mode actuel)") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN");
      const m = str(a.mode);
      if (!m) return { ok: true, mode: await modeGarde() };
      if (m !== "observation" && m !== "bloquant") return { ok: false, error: "mode : observation ou bloquant." };
      return { ok: true, mode: await ecrireModeGarde(m) };
    },
  },

  // ── Boîte « À répondre » (L4-06, page /messages) ───────────────────────────
  {
    nom: "messages.aRepondre",
    module: "conversations",
    categorie: "lecture",
    description:
      "Boîte « À répondre » (page Messages) : les leads dont le DERNIER message (texto ou courriel) vient du client, non archivés, non désabonnés et pas marqués « traités » depuis. Triés : passés à l'humain (HANDOFF) en tête, puis dernier message reçu (récent d'abord). " +
      "Par fil : leadId, nom, assigné, type de travaux, dernier message (canal, sens, IA ou non, date UTC, extrait), recuLe (dernier message reçu), traiteLe, aRepondre. " +
      "Autres vues : `tous`, `ia` (l'IA a écrit en dernier et a encore la main), `fermes` (marqués traités). Pour lire un fil : conversations.lire ; pour répondre : texto_lead / courriel_lead ; sans répondre : messages.marquerTraite.",
    schema: {
      type: "object",
      properties: {
        vue: S.choix(VUES_BOITE, "Vue (défaut a-repondre)"),
        canal: S.choix(CANAUX_BOITE, "Canal du dernier message (défaut tous)"),
        limite: S.nombre("Nombre de fils (de 50 à 500, défaut 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      return lireBoite(lireFiltres({ vue: str(a.vue), canal: str(a.canal), n: str(a.limite) }));
    },
  },
  {
    nom: "messages.marquerTraite",
    module: "conversations",
    categorie: "interne",
    description:
      "Marque un fil « traité » sans répondre (ex. « ok merci ») : il sort de la boîte « À répondre » jusqu'au prochain message de la personne. Rien n'est envoyé. " +
      "Lead (texto, courriel) : leadId. Autres canaux (messages.autresCanaux) : canal (messenger, instagram, partenaires, sous-traitants) + refId de la ligne (conversation ChatbotX, partenaire ou sous-traitant).",
    schema: {
      type: "object",
      properties: {
        leadId: S.id("Lead (fil texto / courriel)"),
        canal: S.choix(CANAUX_AUTRES, "Canal hors leads (avec refId)"),
        refId: S.id("refId de la ligne de messages.autresCanaux (avec canal)"),
      },
    },
    appeler: (a) => (str(a.canal) ? marquerTraite(str(a.refId), str(a.canal)) : marquerTraite(str(a.leadId))),
  },
  // ── Boîte Messages, canaux hors leads (L7-09, vague 6 : lecture seulement) ──
  {
    nom: "messages.autresCanaux",
    module: "conversations",
    categorie: "lecture",
    description:
      "Boîte « Messages », canaux HORS leads (page Messages, filtres Messenger / Instagram / Partenaires / Sous-traitants) : une ligne par conversation, la plus récemment reçue d'abord. " +
      "Messenger / Instagram = 50 conversations les plus récentes de ChatbotX (lues au plus 4 s ; à répondre = un humain est attendu, ou bot coupé et le client a écrit en dernier). Partenaires et sous-traitants = seulement ceux qui ont déjà répondu (à répondre = leur message est le dernier). " +
      "Par ligne : canal, refId (conversation ChatbotX, partenaire ou sous-traitant), personne, dernier message (entrant, auteur, date UTC, extrait), recuLe, aRepondre, sansReponse (STOP, simple réaction ou réponse automatique en dernier = rien à faire, vue fermes), botActif, lien (écran où répondre). `indisponibles` = sources illisibles (ChatbotX en panne…). " +
      "Sans répondre : messages.marquerTraite (canal + refId). Pour lire ou répondre, chatbot_conversation / chatbot.repondre (Messenger, Instagram), referencement.messagesPartenaire (partenaires), module sous_traitants (sous-traitants). Les leads (texto, courriel) : messages.aRepondre.",
    schema: {
      type: "object",
      properties: {
        vue: S.choix(VUES_BOITE, "Vue (défaut a-repondre ; ia = le bot a la main)"),
        canal: S.choix(["tous", ...CANAUX_AUTRES], "Canal (défaut tous)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const f = lireFiltres({ vue: str(a.vue), canal: str(a.canal) });
      return lireAutresCanaux({ vue: f.vue, canal: f.canal });
    },
  },

  // ── Lectures ──────────────────────────────────────────────────────────────
  {
    nom: "conversations.lister",
    module: "conversations",
    categorie: "lecture",
    description: "Conversations SMS / courriel récentes avec les leads (onglet Conversations) : lead, dernier message (extrait, sens, canal, IA ou non), date. Les plus récentes d'abord.",
    schema: { type: "object", properties: { limite: S.nombre("Nombre de conversations (défaut 20, max 50)"), canal: S.choix(["SMS", "EMAIL"], "Filtrer par canal (facultatif)") } },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const take = Math.min(50, Math.max(1, nombre(a.limite) ?? 20));
      const canal = str(a.canal);
      const { db } = await prismaOrg();
      const derniers = await db.leadMessage.findMany({
        where: canal ? { channel: canal } : {},
        orderBy: { createdAt: "desc" },
        distinct: ["leadId"],
        take,
        select: { leadId: true, channel: true, direction: true, body: true, aiGenerated: true, createdAt: true, lead: { select: { title: true, phone: true, stage: true, engagementStatus: true } } },
      });
      return derniers.map((m) => ({
        leadId: m.leadId,
        lead: m.lead.title,
        telephone: m.lead.phone,
        etape: m.lead.stage,
        engagement: m.lead.engagementStatus,
        dernier: { canal: m.channel, sens: m.direction, ia: m.aiGenerated, le: m.createdAt, extrait: m.body.slice(0, 200) },
      }));
    },
  },
  {
    nom: "conversations.lire",
    module: "conversations",
    categorie: "lecture",
    description:
      "Fil SMS / courriel d'un lead (du plus ancien au plus récent, derniers messages seulement) + le brouillon de réponse IA « ✍️ » en attente s'il y en a un. " +
      "Avec `clientId` au lieu de `leadId` : la conversation de la fiche client, c.-à-d. les messages de TOUS ses leads (un client déjà servi qui revient en a plusieurs) en ordre chronologique, chaque message avec son `leadId` et la liste des fils (lead, étape, projets).",
    schema: {
      type: "object",
      properties: { leadId: S.id("Lead (ou clientId)"), clientId: S.id("Client : tous ses leads (au lieu de leadId)"), limite: S.nombre("Nombre de derniers messages (défaut 30, max 50 ; 100 avec clientId)") },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const leadId = str(a.leadId);
      const clientId = str(a.clientId);
      const { db } = await prismaOrg();
      if (!leadId && clientId) {
        const take = Math.min(100, Math.max(1, nombre(a.limite) ?? 30));
        const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } });
        if (!client) return { ok: false, error: "Client introuvable." };
        const leads = await db.lead.findMany({
          where: { clientId },
          orderBy: { createdAt: "asc" },
          select: { id: true, title: true, stage: true, createdAt: true, projects: { select: { id: true, name: true } } },
        });
        const messages = leads.length
          ? await db.leadMessage.findMany({
              where: { leadId: { in: leads.map((l) => l.id) } },
              orderBy: { createdAt: "desc" },
              take,
              select: { leadId: true, channel: true, direction: true, body: true, aiGenerated: true, createdAt: true },
            })
          : [];
        return {
          client,
          fils: leads,
          messages: messages.reverse().map((m) => ({ leadId: m.leadId, canal: m.channel, sens: m.direction, ia: m.aiGenerated, le: m.createdAt, texte: m.body.slice(0, 2000) })),
        };
      }
      if (!leadId) return { ok: false, error: "leadId ou clientId requis." };
      const take = Math.min(50, Math.max(1, nombre(a.limite) ?? 30));
      const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, phone: true, stage: true, engagementStatus: true, lastContactedAt: true } });
      if (!lead) return { ok: false, error: "Lead introuvable." };
      const [messages, brouillon] = await Promise.all([
        db.leadMessage.findMany({
          where: { leadId },
          orderBy: { createdAt: "desc" },
          take,
          select: { channel: true, direction: true, body: true, aiGenerated: true, createdAt: true },
        }),
        db.todo.findFirst({ where: { leadId, titre: { startsWith: "✍️" }, statut: { not: "FAIT" } }, orderBy: { createdAt: "desc" }, select: { titre: true, description: true, createdAt: true } }),
      ]);
      return {
        lead,
        messages: messages.reverse().map((m) => ({ canal: m.channel, sens: m.direction, ia: m.aiGenerated, le: m.createdAt, texte: m.body.slice(0, 2000) })),
        brouillonIa: brouillon,
      };
    },
  },
];
