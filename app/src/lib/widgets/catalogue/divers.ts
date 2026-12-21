/**
 * Widgets (vague 18) — catalogue DIVERS : marketing, messages, équipe, système et perso.
 *
 * Règles du contrat (../types.ts) : lecture seule par `ctx.db`, 1 à 3 requêtes, au plus 12 lignes, heure de Québec.
 * Lectures existantes réutilisées : cohorte de Rendement (coût par lead), boîte « À répondre » (lib/messages),
 * récurrence et visibilité de l'agenda d'équipe (lib/agenda), règle de stockage (lib/acces/stockage), verrou banque.
 * Vie privée : jamais de téléphone ni de courriel d'un client (prénom + ville au plus) ; rien de bancaire sans
 * `ctx.peutBanque` ; un message d'erreur de job n'est jamais montré (il peut contenir une adresse).
 * Widgets « perso » : aucune requête (sauf « Mes tâches perso »), tout vient des options, affiché en texte brut.
 */
import type { Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget, DonneesWidget, LigneWidget, OptionWidget, Ton } from "../types";
import { heureQuebec, jourCourtQuebec, montant, prenomVille, tronquer, periodeQuebec, heures, pourcent } from "../aides";
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, lundiDe } from "@/lib/fuseau-quebec";
import { navItems } from "@/lib/nav";
import { cohorte } from "@/lib/rendement/lecture";
import { periodeDesInstants, periodeGlissante } from "@/lib/rendement/periode";
import { compterARepondre, lireBoite } from "@/lib/messages/boite";
import { compterAutresARepondre } from "@/lib/messages/compte-autres";
import { occurrences } from "@/lib/agenda/recurrence";
import { niveauVisibilite } from "@/lib/agenda/visibilite";
import { typeAgenda } from "@/lib/agenda/types";
import { regleStockage, OCTETS_PAR_GO } from "@/lib/acces/stockage";
import { outilBanquePrive } from "@/lib/finances-privees/verrou";

// ── Rôles ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];
const ADMINS: Role[] = ["SUPERADMIN", "ADMIN"];
const CHANTIER: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET"];
/** Tous les rôles qui ont des widgets (jamais SOUS_TRAITANT ni VENDEUR_PAP). */
const TOUS: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"];

// ── Aides du catalogue ────────────────────────────────────────────────────────────────────────────────────────────
type Opts = Record<string, string | number | boolean>;
const H = 3_600_000;

function nb(o: Opts, cle: string, defaut: number, min = 1, max = 12): number {
  const v = Number(o[cle]);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : defaut;
}
const txt = (o: Opts, cle: string, defaut = ""): string => (typeof o[cle] === "string" ? (o[cle] as string) : defaut);
const optLignes = (defaut = 5, max = 12): OptionWidget => ({ cle: "lignes", libelle: "Nombre de lignes", type: "nombre", defaut, min: 1, max });
/** Lignes selon la taille : petit = 3, sinon l'option. */
const lignesPour = (o: Opts, taille: string, defaut = 5) => (taille === "petit" ? Math.min(3, nb(o, "lignes", defaut)) : nb(o, "lignes", defaut));
const vide = (message: string, lien?: string): DonneesWidget => ({ genre: "vide", message, ...(lien ? { lien } : {}) });
/** « 14 h 05 » aujourd'hui, sinon « lun. 3 févr. ». */
const quand = (d: Date, maintenant: Date) => (aujourdhuiQuebec(d) === aujourdhuiQuebec(maintenant) ? heureQuebec(d) : jourCourtQuebec(d));
/** Date d'une colonne @db.Date (minuit UTC) pour un jour de Québec. */
const colonneDate = (jour: string) => new Date(`${jour}T00:00:00Z`);
const prenom = (nom: string | null | undefined) => (nom ?? "").trim().split(/\s+/)[0] || "Quelqu'un";
const liste = (lignes: LigneWidget[], lien?: string, plus?: number): DonneesWidget => ({ genre: "liste", lignes, ...(lien ? { lien } : {}), ...(plus && plus > 0 ? { plus } : {}) });

/** Pages du CRM proposées aux raccourcis : liste FERMÉE tirée du menu (jamais une URL libre). Filtrée par rôle au chargement. */
const PAGES_CRM: { valeur: string; libelle: string }[] = [...new Map(navItems.map((i) => [i.href, i.label])).entries()].map(([valeur, libelle]) => ({ valeur, libelle }));
const CHOIX_PAGES = [{ valeur: "", libelle: "(aucune)" }, ...PAGES_CRM];
const pagesPermises = (role: Role) => new Set(navItems.filter((i) => i.roles.includes(role)).map((i) => i.href));
const libellePage = (href: string) => PAGES_CRM.find((p) => p.valeur === href)?.libelle ?? href;

const SOURCES: Record<string, string> = {
  REFERENCE: "Référence", WEB: "Site web", EMAIL: "Courriel", TELEPHONE: "Téléphone", RESEAU_SOCIAL: "Réseaux sociaux",
  PUBLICITE: "Publicité", SOUMISSION_RENOVATION: "SoumissionRénovation", VISUALISEUR_IA: "Visualiseur", PORTE_A_PORTE: "Porte-à-porte", AUTRE: "Autre",
};
const ROLES_LIBELLES: Record<string, string> = {
  SUPERADMIN: "Propriétaire", ADMIN: "Admin", OFFICE: "Bureau", FIELD: "Terrain", CHARGE_PROJET: "Chargé de projet", COMPTABLE: "Comptable",
  SOUS_TRAITANT: "Sous-traitant", VENDEUR_PAP: "Porte-à-porte",
};

/** Occurrences visibles de l'agenda d'équipe sur [debut, fin[ (récurrence et visibilité de lib/agenda). Une requête. */
async function agenda(ctx: CtxWidget, debut: Date, fin: Date, types: string[]) {
  const evs = await ctx.db.evenementAgenda.findMany({
    where: {
      type: { in: types },
      debut: { lt: fin },
      OR: [{ recFreq: null, fin: { gt: debut } }, { recFreq: { not: null }, OR: [{ recFin: null }, { recFin: { gte: debut } }] }],
    },
    select: {
      id: true, titre: true, type: true, debut: true, fin: true, journeeEntiere: true, visibilite: true, createurId: true,
      recFreq: true, recJours: true, recFin: true, exceptions: true,
      participants: { select: { userId: true, user: { select: { name: true } } } },
    },
    take: 100,
  });
  const moi = { id: ctx.utilisateur.id, role: ctx.utilisateur.role };
  return evs
    .flatMap((e) => {
      const niveau = niveauVisibilite({ visibilite: e.visibilite, createurId: e.createurId, participantIds: e.participants.map((p) => p.userId) }, moi);
      if (niveau === "rien") return [];
      const qui = e.participants.length ? e.participants.map((p) => prenom(p.user.name)).join(", ") : "Toute l'équipe";
      return occurrences(e, debut, fin).map((o) => ({ ...o, id: e.id, journee: e.journeeEntiere, qui, type: e.type, titre: niveau === "occupe" ? "Occupé" : e.titre }));
    })
    .sort((a, b) => a.debut.getTime() - b.debut.getTime());
}

const CITATIONS = [
  "Mesure deux fois, coupe une fois.",
  "Un chantier propre est un chantier sécuritaire.",
  "Le travail bien fait parle de lui-même.",
  "La qualité, c'est faire les choses bien quand personne ne regarde.",
  "Un bon plan aujourd'hui vaut mieux qu'un plan parfait demain.",
  "Chaque client satisfait est notre meilleure publicité.",
  "On ne bâtit rien de solide sans de bonnes fondations.",
  "La sécurité n'est pas une option, c'est une habitude.",
  "Un outil rangé est un outil retrouvé.",
  "Écouter le client, c'est déjà commencer les travaux.",
  "Les détails font la différence entre bien et excellent.",
  "Une équipe qui se parle est une équipe qui avance.",
  "Prends le temps de bien faire : refaire coûte plus cher.",
  "Le niveau ne ment jamais.",
  "Promets ce que tu peux tenir, puis fais un peu plus.",
  "Une bonne journée commence par un bon plan de match.",
  "La ponctualité est la première marque de respect.",
  "Chaque pièce rénovée raconte une histoire.",
  "Le fini, c'est ce que le client voit tous les jours.",
  "Un problème signalé tôt est un problème à moitié réglé.",
  "Le métier s'apprend un geste à la fois.",
  "Laisse les lieux plus propres qu'à ton arrivée.",
  "La confiance se gagne en gouttes et se perd en seaux.",
  "Bien communiquer évite bien des retouches.",
  "Le bon matériau au bon endroit, c'est la moitié du travail.",
  "Fier de son ouvrage, du premier clou au dernier coup de pinceau.",
  "Une question de plus vaut mieux qu'une erreur de plus.",
  "La patience est un outil comme les autres.",
  "On bâtit des maisons, mais surtout des relations.",
  "Ce qui est bien commencé est à moitié fait.",
];

// ── Catalogue ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const WIDGETS_DIVERS: DefinitionWidget[] = [
  // ─── MARKETING ─────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "marketing.cout-par-lead",
    titre: "Coût par lead",
    description: "Ce que coûte un lead valide (pubs, leads achetés, dépenses saisies), même calcul que la page Rendement.",
    categorie: "marketing", icone: "DollarSign", roles: BUREAU, fonction: "site_web", tailles: ["petit", "moyen"], fraicheurS: 900,
    options: [{ cle: "periode", libelle: "Période", type: "choix", defaut: "mois", choix: [{ valeur: "mois", libelle: "Ce mois" }, { valeur: "30", libelle: "30 derniers jours" }, { valeur: "90", libelle: "90 derniers jours" }] }],
    async charger(ctx, o) {
      const choix = txt(o, "periode", "mois");
      const m = periodeQuebec("mois", ctx.maintenant);
      const p = choix === "30" || choix === "90" ? periodeGlissante(Number(choix), ctx.maintenant) : periodeDesInstants(m.debut, ctx.maintenant);
      const c = await cohorte(ctx.db, p);
      const depense = c.depenses.reduce((t, d) => t + d.montant, 0);
      if (!c.leads.length) return vide("Aucun lead valide sur la période.", "/rendement");
      return { genre: "chiffre", valeur: montant(depense / c.leads.length), libelle: "par lead", sous: `${c.leads.length} leads · ${montant(depense)} dépensés`, lien: "/rendement" };
    },
  },
  {
    id: "marketing.leads-par-source",
    titre: "Leads par source",
    description: "D'où viennent les nouveaux leads (site, pubs, références…) sur la période choisie.",
    categorie: "marketing", icone: "PieChart", roles: BUREAU, fonction: "site_web", tailles: ["moyen", "grand"], fraicheurS: 600,
    options: [{ cle: "jours", libelle: "Jours", type: "nombre", defaut: 30, min: 1, max: 365 }],
    async charger(ctx, o) {
      const p = periodeGlissante(nb(o, "jours", 30, 1, 365), ctx.maintenant);
      const g = await ctx.db.lead.groupBy({ by: ["source"], where: { createdAt: { gte: p.debut, lt: p.fin } }, _count: { _all: true } });
      if (!g.length) return vide("Aucun lead sur la période.", "/rendement");
      const parts = g
        .map((x) => ({ etiquette: SOURCES[String(x.source ?? "")] ?? "Non précisée", valeur: x._count._all }))
        .sort((a, b) => b.valeur - a.valeur);
      const tete = parts.slice(0, 6);
      const reste = parts.slice(6).reduce((t, x) => t + x.valeur, 0);
      return { genre: "repartition", parts: reste ? [...tete, { etiquette: "Autres", valeur: reste }] : tete, libelle: `${p.jours} derniers jours`, lien: "/rendement" };
    },
  },
  {
    id: "marketing.leads-par-jour",
    titre: "Leads par jour",
    description: "Nombre de nouveaux leads chaque jour, pour voir les creux et les pointes.",
    categorie: "marketing", icone: "BarChart3", roles: BUREAU, fonction: "crm", tailles: ["moyen", "grand"], fraicheurS: 600,
    options: [{ cle: "jours", libelle: "Jours", type: "choix", defaut: "14", choix: [{ valeur: "7", libelle: "7 jours" }, { valeur: "14", libelle: "14 jours" }, { valeur: "30", libelle: "30 jours" }] }],
    async charger(ctx, o) {
      const n = [7, 14, 30].includes(Number(o.jours)) ? Number(o.jours) : 14;
      const p = periodeGlissante(n, ctx.maintenant);
      const leads = await ctx.db.lead.findMany({ where: { createdAt: { gte: p.debut, lt: p.fin } }, select: { createdAt: true }, take: 3000 });
      const compte = new Map<string, number>();
      for (const l of leads) compte.set(aujourdhuiQuebec(l.createdAt), (compte.get(aujourdhuiQuebec(l.createdAt)) ?? 0) + 1);
      const points = Array.from({ length: p.jours }, (_, i) => {
        const j = decalerJour(p.jourDebut, i);
        return { etiquette: `${j.slice(8)}/${j.slice(5, 7)}`, valeur: compte.get(j) ?? 0 };
      });
      return { genre: "serie", points, libelle: "Nouveaux leads", total: `${leads.length} leads`, lien: "/leads/entonnoir" };
    },
  },
  {
    id: "marketing.depenses-pub",
    titre: "Dépenses pub du mois",
    description: "Argent dépensé ce mois-ci en publicité (Meta, Google) et en dépenses marketing saisies à la main.",
    categorie: "marketing", icone: "Megaphone", roles: BUREAU, fonction: "site_web", tailles: ["petit", "moyen"], fraicheurS: 900,
    async charger(ctx, _o, taille) {
      const m = periodeQuebec("mois", ctx.maintenant);
      const finJour = decalerJour(m.jour, 1);
      const [pubs, saisies] = await Promise.all([
        ctx.db.adInsight.groupBy({ by: ["platform"], where: { date: { gte: colonneDate(`${m.jour.slice(0, 8)}01`), lt: colonneDate(finJour) } }, _sum: { spend: true } }),
        ctx.db.depenseMarketing.aggregate({ where: { supprimeLe: null, date: { gte: colonneDate(`${m.jour.slice(0, 8)}01`), lt: colonneDate(finJour) } }, _sum: { montant: true } }),
      ]);
      const parts = [
        ...pubs.map((x) => ({ etiquette: x.platform === "META" ? "Meta" : "Google", valeur: Math.round(Number(x._sum.spend ?? 0)) })),
        { etiquette: "Saisies à la main", valeur: Math.round(Number(saisies._sum.montant ?? 0)) },
      ].filter((x) => x.valeur > 0);
      const total = parts.reduce((t, x) => t + x.valeur, 0);
      if (!total) return vide("Aucune dépense ce mois-ci.", "/pubs");
      if (taille === "petit") return { genre: "chiffre", valeur: montant(total), libelle: "dépensés ce mois", lien: "/pubs" };
      return { genre: "repartition", parts, libelle: `${montant(total)} ce mois`, lien: "/pubs" };
    },
  },
  {
    id: "marketing.meilleures-pubs",
    titre: "Meilleures pubs Meta",
    description: "Les pubs Meta qui amènent des leads au plus bas coût (leads comptés par Meta) sur la période.",
    categorie: "marketing", icone: "Trophy", roles: BUREAU, fonction: "site_web", tailles: ["moyen", "grand"], fraicheurS: 1800,
    options: [{ cle: "jours", libelle: "Jours", type: "nombre", defaut: 30, min: 7, max: 365 }, optLignes(3, 8)],
    async charger(ctx, o, taille) {
      const p = periodeGlissante(nb(o, "jours", 30, 7, 365), ctx.maintenant);
      const g = await ctx.db.adInsightDetail.groupBy({
        by: ["externalId"],
        where: { platform: "META", level: "AD", date: { gte: colonneDate(p.jourDebut), lt: colonneDate(decalerJour(p.jourFin, 1)) } },
        _sum: { spend: true, leads: true },
      });
      const classees = g
        .map((x) => ({ id: x.externalId, depense: Number(x._sum.spend ?? 0), leads: x._sum.leads ?? 0 }))
        .filter((x) => x.leads > 0)
        .sort((a, b) => a.depense / a.leads - b.depense / b.leads)
        .slice(0, lignesPour(o, taille, 3));
      if (!classees.length) return vide("Aucune pub Meta avec des leads sur la période.", "/pubs");
      const noms = await ctx.db.adEntity.findMany({ where: { platform: "META", externalId: { in: classees.map((x) => x.id) } }, select: { externalId: true, name: true } });
      const nom = new Map(noms.map((x) => [x.externalId, x.name]));
      return liste(
        classees.map((x) => ({ titre: tronquer(nom.get(x.id) ?? `Pub ${x.id}`, 40), sous: `${x.leads} leads · ${montant(x.depense)}`, valeur: `${montant(x.depense / x.leads)} / lead`, lien: "/pubs" })),
        "/pubs",
      );
    },
  },
  {
    id: "marketing.prochaine-infolettre",
    titre: "Prochaine infolettre",
    description: "Quand part la prochaine infolettre et si elle est prête ou bloquée.",
    categorie: "marketing", icone: "Newspaper", roles: BUREAU, fonction: "infolettre", tailles: ["petit", "moyen"], fraicheurS: 600,
    async charger(ctx) {
      const i = await ctx.db.infolettre.findFirst({
        where: { statut: { in: ["PRETE", "BLOQUEE"] }, envoiAt: { gte: ctx.maintenant } },
        orderBy: { envoiAt: "asc" },
        select: { numero: true, envoiAt: true, statut: true, raisonBlocage: true },
      });
      if (!i) return vide("Aucune infolettre à venir.", "/marketing-analyse/infolettre");
      const bloquee = i.statut === "BLOQUEE";
      return liste(
        [{
          titre: `Infolettre n° ${i.numero}`,
          sous: bloquee ? `Bloquée${i.raisonBlocage ? ` : ${tronquer(i.raisonBlocage, 60)}` : ""}` : "Prête, elle part toute seule",
          valeur: `${jourCourtQuebec(i.envoiAt)} ${heureQuebec(i.envoiAt)}`,
          ton: bloquee ? "attention" : "bon",
          lien: "/marketing-analyse/infolettre",
        }],
        "/marketing-analyse/infolettre",
      );
    },
  },

  // ─── MESSAGES ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "messages.a-repondre",
    titre: "Messages à répondre",
    description: "Combien de conversations attendent une réponse (leads, partenaires, sous-traitants).",
    categorie: "messages", icone: "MessageSquareReply", roles: BUREAU, fonction: "crm", tailles: ["petit"], fraicheurS: 60,
    async charger(ctx) {
      const [leads, autres] = await Promise.all([compterARepondre(ctx.organizationId), compterAutresARepondre(ctx.organizationId)]);
      const total = leads + autres;
      return { genre: "chiffre", valeur: String(total), libelle: "à répondre", sous: `${leads} leads · ${autres} partenaires et sous-traitants`, ton: total ? "attention" : "bon", lien: "/messages" };
    },
  },
  {
    id: "messages.fils-a-repondre",
    titre: "Conversations à répondre",
    description: "Les leads qui ont écrit en dernier : prénom, début du message et quand.",
    categorie: "messages", icone: "Inbox", roles: BUREAU, fonction: "crm", tailles: ["moyen", "grand"], fraicheurS: 60,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const n = lignesPour(o, taille);
      const b = await lireBoite({ vue: "a-repondre", canal: "tous", limite: n }, ctx.organizationId);
      if (!b.fils.length) return vide("Rien à répondre. Bravo !", "/messages");
      return liste(
        b.fils.slice(0, n).map((f) => ({ titre: prenomVille(f.nom), sous: tronquer(f.dernier.extrait, 40), valeur: quand(f.dernier.le, ctx.maintenant), ton: "attention" as Ton, lien: `/leads/${f.leadId}` })),
        "/messages",
        b.total - Math.min(n, b.fils.length),
      );
    },
  },
  {
    id: "messages.derniers-textos",
    titre: "Derniers textos reçus",
    description: "Les derniers textos reçus des leads : prénom et début du message.",
    categorie: "messages", icone: "MessageCircle", roles: BUREAU, fonction: "crm", tailles: ["moyen", "grand"], fraicheurS: 60,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const msgs = await ctx.db.leadMessage.findMany({
        where: { direction: "INBOUND", channel: "SMS" },
        orderBy: { createdAt: "desc" },
        take: lignesPour(o, taille),
        select: { id: true, body: true, createdAt: true, leadId: true, lead: { select: { title: true, city: true } } },
      });
      if (!msgs.length) return vide("Aucun texto reçu.", "/messages");
      return liste(msgs.map((m) => ({ titre: prenomVille(m.lead.title, m.lead.city), sous: tronquer(m.body, 40), valeur: quand(m.createdAt, ctx.maintenant), lien: `/leads/${m.leadId}` })), "/messages");
    },
  },
  {
    id: "messages.notifications",
    titre: "Mes notifications",
    description: "Les notifications de la cloche que je n'ai pas encore lues.",
    categorie: "messages", icone: "Bell", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 60,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const ou = { userId: ctx.utilisateur.id, luLe: null };
      if (taille === "petit") {
        const n = await ctx.db.notification.count({ where: ou });
        return { genre: "chiffre", valeur: String(n), libelle: n > 1 ? "non lues" : "non lue", ton: n ? "attention" : "neutre" };
      }
      const n = lignesPour(o, taille);
      const [total, notes] = await Promise.all([
        ctx.db.notification.count({ where: ou }),
        ctx.db.notification.findMany({ where: ou, orderBy: { createdAt: "desc" }, take: n, select: { id: true, titre: true, corps: true, href: true, createdAt: true } }),
      ]);
      if (!notes.length) return vide("Aucune notification non lue.");
      return liste(
        notes.map((x) => ({ titre: tronquer(x.titre, 60), sous: x.corps ? tronquer(x.corps, 60) : undefined, valeur: quand(x.createdAt, ctx.maintenant), ...(x.href?.startsWith("/") ? { lien: x.href } : {}) })),
        undefined,
        total - notes.length,
      );
    },
  },
  {
    id: "messages.approbations-ia",
    titre: "Approbations IA en attente",
    description: "Les actions demandées par l'IA (envois, argent, suppressions) qui attendent ma décision.",
    // Choix prudent : la page d'approbation n'admet un ADMIN que hors organisation opératrice ; le widget reste au SUPERADMIN.
    categorie: "messages", icone: "ShieldCheck", roles: ["SUPERADMIN"], tailles: ["petit", "moyen"], fraicheurS: 60,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const brutes = await ctx.db.actionEnAttente.findMany({ where: { statut: "EN_ATTENTE" }, orderBy: { createdAt: "asc" }, take: 30, select: { id: true, outil: true, creeeParNom: true, createdAt: true } });
      const actions = ctx.peutBanque ? brutes : (await Promise.all(brutes.map(async (a) => ((await outilBanquePrive(a.outil)) ? null : a)))).filter((a): a is (typeof brutes)[number] => !!a);
      if (taille === "petit") return { genre: "chiffre", valeur: String(actions.length), libelle: "en attente", ton: actions.length ? "attention" : "bon", lien: "/securite/approbations" };
      if (!actions.length) return vide("Aucune demande en attente.", "/securite/approbations");
      const n = lignesPour(o, taille);
      return liste(
        actions.slice(0, n).map((a) => ({ titre: a.outil.replace(/^action:/, ""), sous: `Par ${a.creeeParNom}`, valeur: quand(a.createdAt, ctx.maintenant), ton: "attention" as Ton, lien: "/securite/approbations" })),
        "/securite/approbations",
        actions.length - n,
      );
    },
  },
  {
    id: "messages.chat-recents",
    titre: "Chat de l'équipe",
    description: "Les derniers messages de mes canaux du chat interne ; les non lus ressortent.",
    categorie: "messages", icone: "MessagesSquare", roles: CHANTIER, fonction: "chat_interne", tailles: ["petit", "moyen", "grand"], fraicheurS: 60,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const moi = ctx.utilisateur.id;
      const membres = await ctx.db.chatMembre.findMany({ where: { userId: moi, canal: { archiveLe: null } }, select: { canalId: true, luJusqua: true }, take: 60 });
      if (!membres.length) return vide("Aucun canal de chat.", "/chat");
      if (taille === "petit") {
        const n = await ctx.db.chatMessage.count({
          where: { supprimeLe: null, auteurId: { not: moi }, OR: membres.map((m) => ({ canalId: m.canalId, ...(m.luJusqua ? { createdAt: { gt: m.luJusqua } } : {}) })) },
        });
        return { genre: "chiffre", valeur: String(n), libelle: n > 1 ? "messages non lus" : "message non lu", ton: n ? "attention" : "neutre", lien: "/chat" };
      }
      const lu = new Map(membres.map((m) => [m.canalId, m.luJusqua]));
      const msgs = await ctx.db.chatMessage.findMany({
        where: { canalId: { in: membres.map((m) => m.canalId) }, supprimeLe: null, parentId: null },
        orderBy: { createdAt: "desc" },
        take: lignesPour(o, taille),
        select: { id: true, texte: true, createdAt: true, canalId: true, auteurId: true, auteur: { select: { name: true } }, canal: { select: { nom: true, type: true } } },
      });
      if (!msgs.length) return vide("Aucun message.", "/chat");
      return liste(
        msgs.map((m) => {
          const l = lu.get(m.canalId);
          const nonLu = m.auteurId !== moi && (!l || m.createdAt > l);
          return {
            titre: `${prenom(m.auteur?.name)} · ${m.canal.type === "PRIVE" ? "privé" : `#${m.canal.nom ?? "canal"}`}`,
            sous: tronquer(m.texte, 50),
            valeur: quand(m.createdAt, ctx.maintenant),
            ...(nonLu ? { ton: "attention" as Ton } : {}),
            lien: "/chat",
          };
        }),
        "/chat",
      );
    },
  },

  // ─── ÉQUIPE ────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "equipe.qui-travaille",
    titre: "Qui travaille en ce moment",
    description: "Les employés pointés maintenant (prénom et heure d'arrivée).",
    categorie: "equipe", icone: "UserCheck", roles: BUREAU, fonction: "pointage", tailles: ["petit", "moyen", "grand"], fraicheurS: 120,
    options: [optLignes(8)],
    async charger(ctx, o, taille) {
      const ouverts = await ctx.db.timeClockEntry.findMany({
        where: { clockOut: null, clockIn: { gte: new Date(ctx.maintenant.getTime() - 18 * H) } },
        orderBy: { clockIn: "asc" },
        take: 50,
        select: { id: true, clockIn: true, resource: { select: { nom: true } } },
      });
      if (taille === "petit") return { genre: "chiffre", valeur: String(ouverts.length), libelle: "au travail", lien: "/pointage/gestion" };
      if (!ouverts.length) return vide("Personne n'est pointé en ce moment.", "/pointage/gestion");
      const n = lignesPour(o, taille, 8);
      return liste(ouverts.slice(0, n).map((e) => ({ titre: prenom(e.resource.nom), valeur: `depuis ${heureQuebec(e.clockIn)}`, ton: "bon" as Ton })), "/pointage/gestion", ouverts.length - n);
    },
  },
  {
    id: "equipe.presence",
    titre: "Présence de l'équipe",
    description: "Combien d'employés actifs sont pointés en ce moment.",
    categorie: "equipe", icone: "Users", roles: BUREAU, fonction: "pointage", tailles: ["petit", "moyen"], fraicheurS: 120,
    async charger(ctx) {
      const [employes, pointes] = await Promise.all([
        ctx.db.resource.count({ where: { type: "EMPLOYE", actif: true } }),
        ctx.db.timeClockEntry.findMany({ where: { clockOut: null, clockIn: { gte: new Date(ctx.maintenant.getTime() - 18 * H) } }, select: { resourceId: true }, distinct: ["resourceId"], take: 200 }),
      ]);
      if (!employes) return vide("Aucun employé actif.", "/equipe");
      return { genre: "progression", valeur: pointes.length, cible: employes, libelle: "employés pointés", texte: `${pointes.length} sur ${employes}`, lien: "/pointage/gestion" };
    },
  },
  {
    id: "equipe.heures-semaine",
    titre: "Heures de l'équipe cette semaine",
    description: "Heures pointées par chaque employé depuis lundi (quart en cours compris).",
    categorie: "equipe", icone: "Timer", roles: BUREAU, fonction: "pointage", tailles: ["petit", "moyen", "grand"], fraicheurS: 600,
    options: [optLignes(6)],
    async charger(ctx, o, taille) {
      const s = periodeQuebec("semaine", ctx.maintenant);
      const entrees = await ctx.db.timeClockEntry.findMany({
        where: { clockIn: { gte: s.debut, lt: s.fin } },
        select: { resourceId: true, clockIn: true, clockOut: true, heuresTravaillees: true, resource: { select: { nom: true } } },
        take: 1000,
      });
      const par = new Map<string, { nom: string; h: number }>();
      for (const e of entrees) {
        const h = e.heuresTravaillees != null ? Number(e.heuresTravaillees) : ((e.clockOut ?? ctx.maintenant).getTime() - e.clockIn.getTime()) / H;
        const x = par.get(e.resourceId) ?? { nom: e.resource.nom, h: 0 };
        x.h += Math.max(0, h);
        par.set(e.resourceId, x);
      }
      const total = [...par.values()].reduce((t, x) => t + x.h, 0);
      if (taille === "petit") return { genre: "chiffre", valeur: heures(total), libelle: "cette semaine", sous: `${par.size} employés`, lien: "/pointage/gestion" };
      if (!par.size) return vide("Aucune heure pointée cette semaine.", "/pointage/gestion");
      const n = lignesPour(o, taille, 6);
      const tri = [...par.values()].sort((a, b) => b.h - a.h);
      return liste(tri.slice(0, n).map((x) => ({ titre: prenom(x.nom), valeur: heures(x.h), ton: x.h > 50 ? ("attention" as Ton) : undefined })), "/pointage/gestion", tri.length - n);
    },
  },
  {
    id: "equipe.absences-semaine",
    titre: "Absences de la semaine",
    description: "Congés, indisponibilités et rendez-vous personnels de l'équipe cette semaine (calendrier d'équipe).",
    categorie: "equipe", icone: "CalendarOff", roles: [...BUREAU, "CHARGE_PROJET"], tailles: ["moyen", "grand"], fraicheurS: 600,
    options: [optLignes(6)],
    async charger(ctx, o, taille) {
      const s = periodeQuebec("semaine", ctx.maintenant);
      const occ = await agenda(ctx, s.debut, s.fin, ["INDISPONIBLE", "CONGE", "PERSONNEL"]);
      if (!occ.length) return vide("Personne d'absent cette semaine.", "/agenda");
      const n = lignesPour(o, taille, 6);
      return liste(
        occ.slice(0, n).map((x) => ({ titre: x.qui, sous: `${typeAgenda(x.type).label}${x.titre !== "Occupé" ? ` · ${tronquer(x.titre, 30)}` : ""}`, valeur: x.journee ? jourCourtQuebec(x.debut) : `${jourCourtQuebec(x.debut)} ${heureQuebec(x.debut)}` })),
        "/agenda",
        occ.length - n,
      );
    },
  },
  {
    id: "equipe.evenements",
    titre: "Prochains événements d'équipe",
    description: "Réunions, formations, achats et rappels à venir dans le calendrier d'équipe.",
    categorie: "equipe", icone: "CalendarDays", roles: CHANTIER, tailles: ["moyen", "grand"], fraicheurS: 600,
    options: [{ cle: "jours", libelle: "Jours à venir", type: "nombre", defaut: 14, min: 1, max: 60 }, optLignes(5)],
    async charger(ctx, o, taille) {
      const fin = new Date(ctx.maintenant.getTime() + nb(o, "jours", 14, 1, 60) * 24 * H);
      const occ = await agenda(ctx, ctx.maintenant, fin, ["REUNION", "FORMATION", "BUREAU", "ACHAT", "RAPPEL", "AUTRE"]);
      if (!occ.length) return vide("Aucun événement à venir.", "/planification");
      const n = lignesPour(o, taille);
      return liste(
        occ.slice(0, n).map((x) => ({ titre: tronquer(x.titre, 40), sous: `${typeAgenda(x.type).label} · ${x.qui}`, valeur: x.journee ? jourCourtQuebec(x.debut) : `${jourCourtQuebec(x.debut)} ${heureQuebec(x.debut)}` })),
        "/planification",
        occ.length - n,
      );
    },
  },

  // ─── SYSTÈME ───────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "systeme.sante",
    titre: "Santé du système",
    description: "Tâches automatiques en échec depuis 24 h et en retard de plus de 30 minutes.",
    categorie: "systeme", icone: "Activity", roles: ADMINS, tailles: ["petit", "moyen"], fraicheurS: 300,
    async charger(ctx) {
      const t = ctx.maintenant.getTime();
      // Un job FAILED garde son dernier runAt (lib/jobs/reservation.ts) : « depuis 24 h » = runAt des 24 dernières heures.
      const [echecs, retard] = await Promise.all([
        ctx.db.scheduledJob.count({ where: { status: "FAILED", runAt: { gte: new Date(t - 24 * H) } } }),
        ctx.db.scheduledJob.count({ where: { status: "PENDING", runAt: { lt: new Date(t - 30 * 60_000) } } }),
      ]);
      const ton: Ton = echecs ? "alerte" : retard ? "attention" : "bon";
      return { genre: "chiffre", valeur: echecs || retard ? String(echecs + retard) : "OK", libelle: echecs || retard ? "à regarder" : "tout roule", sous: `${echecs} en échec (24 h) · ${retard} en retard`, ton };
    },
  },
  {
    id: "systeme.jobs-en-attente",
    titre: "Tâches automatiques en attente",
    description: "Les tâches automatiques prévues (rappels, relances, envois) par type.",
    categorie: "systeme", icone: "ListTodo", roles: ADMINS, tailles: ["moyen", "grand"], fraicheurS: 300,
    options: [optLignes(6)],
    async charger(ctx, o, taille) {
      const g = await ctx.db.scheduledJob.groupBy({ by: ["type"], where: { status: "PENDING" }, _count: { _all: true } });
      if (!g.length) return vide("Aucune tâche en attente.");
      const tri = g.map((x) => ({ type: x.type, n: x._count._all })).sort((a, b) => b.n - a.n);
      const n = lignesPour(o, taille, 6);
      return liste(tri.slice(0, n).map((x) => ({ titre: x.type, valeur: String(x.n) })), undefined, tri.length - n);
    },
  },
  {
    id: "systeme.jobs-en-echec",
    titre: "Tâches automatiques en échec",
    description: "Les dernières tâches automatiques abandonnées après leurs essais (type et quand).",
    categorie: "systeme", icone: "AlertTriangle", roles: ADMINS, tailles: ["moyen", "grand"], fraicheurS: 300,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const jobs = await ctx.db.scheduledJob.findMany({ where: { status: "FAILED" }, orderBy: { runAt: "desc" }, take: lignesPour(o, taille), select: { id: true, type: true, runAt: true } });
      if (!jobs.length) return vide("Aucune tâche en échec.");
      return liste(jobs.map((j) => ({ titre: j.type, valeur: quand(j.runAt, ctx.maintenant), ton: "alerte" as Ton })));
    },
  },
  {
    id: "systeme.dernier-import-banque",
    titre: "Dernier import bancaire",
    description: "Date de la transaction la plus récente importée pour chaque compte bancaire.",
    categorie: "systeme", icone: "Landmark", roles: ADMINS, fonction: "banque", tailles: ["petit", "moyen"], fraicheurS: 900,
    async charger(ctx, _o, taille) {
      if (!ctx.peutBanque) return vide("Réservé aux personnes qui ont accès à la banque.");
      const comptes = await ctx.db.bankAccount.findMany({ orderBy: { nom: "asc" }, take: 12, select: { id: true, nom: true, dernierImport: true } });
      if (!comptes.length) return vide("Aucun compte bancaire.", "/comptabilite/banque");
      const vieux = (d: Date | null) => !d || ctx.maintenant.getTime() - d.getTime() > 3 * 24 * H;
      if (taille === "petit") {
        const recent = comptes.map((c) => c.dernierImport).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
        return { genre: "chiffre", valeur: recent ? quand(recent, ctx.maintenant) : "Jamais", libelle: "dernier import", ton: vieux(recent) ? "attention" : "bon", lien: "/comptabilite/banque" };
      }
      return liste(comptes.map((c) => ({ titre: c.nom, valeur: c.dernierImport ? quand(c.dernierImport, ctx.maintenant) : "Jamais", ton: vieux(c.dernierImport) ? ("attention" as Ton) : ("bon" as Ton), lien: "/comptabilite/banque" })), "/comptabilite/banque");
    },
  },
  {
    id: "systeme.stockage",
    titre: "Stockage utilisé",
    description: "Espace occupé par les fichiers de l'entreprise, par rapport à la limite du forfait.",
    categorie: "systeme", icone: "HardDrive", roles: ADMINS, tailles: ["petit", "moyen"], fraicheurS: 1800,
    async charger(ctx) {
      const [usage, regle] = await Promise.all([ctx.db.storageUsage.findFirst({ select: { octetsUtilises: true } }), regleStockage(ctx.organizationId)]);
      const go = Math.round((Number(usage?.octetsUtilises ?? 0) / OCTETS_PAR_GO) * 10) / 10;
      const fmt = (x: number) => `${x.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} Go`;
      if (!regle) return { genre: "chiffre", valeur: fmt(go), libelle: "utilisés", sous: "Aucune limite" };
      const limite = regle.limiteOctets / OCTETS_PAR_GO;
      const pct = pourcent(go, limite);
      return { genre: "progression", valeur: go, cible: limite, libelle: "Stockage", texte: `${fmt(go)} sur ${fmt(limite)}`, ton: pct >= 95 ? "alerte" : pct >= 80 ? "attention" : "bon" };
    },
  },
  {
    id: "systeme.utilisateurs-actifs",
    titre: "Utilisateurs actifs",
    description: "Comptes actifs de l'entreprise par rôle et combien se sont connectés cette semaine.",
    categorie: "systeme", icone: "UsersRound", roles: ADMINS, tailles: ["petit", "moyen"], fraicheurS: 1800,
    async charger(ctx, _o, taille) {
      const membres = await ctx.db.membership.findMany({ where: { organizationId: ctx.organizationId, actif: true, user: { active: true } }, select: { userId: true, role: true }, take: 500 });
      if (!membres.length) return vide("Aucun compte actif.");
      const connectes = await ctx.db.loginEvent.findMany({
        where: { userId: { in: membres.map((m) => m.userId) }, succes: true, createdAt: { gte: new Date(ctx.maintenant.getTime() - 7 * 24 * H) } },
        select: { userId: true },
        distinct: ["userId"],
        take: 500,
      });
      const sous = `${connectes.length} connectés depuis 7 jours`;
      if (taille === "petit") return { genre: "chiffre", valeur: String(membres.length), libelle: "comptes actifs", sous, lien: "/reglages" };
      const par = new Map<string, number>();
      for (const m of membres) par.set(m.role, (par.get(m.role) ?? 0) + 1);
      return { genre: "repartition", parts: [...par].map(([r, v]) => ({ etiquette: ROLES_LIBELLES[r] ?? r, valeur: v })).sort((a, b) => b.valeur - a.valeur), libelle: `${membres.length} comptes · ${sous}`, lien: "/reglages" };
    },
  },
  {
    id: "systeme.connexions-echouees",
    titre: "Connexions refusées",
    description: "Tentatives de connexion refusées sur les comptes de l'entreprise depuis 7 jours.",
    categorie: "systeme", icone: "ShieldAlert", roles: ADMINS, tailles: ["petit"], fraicheurS: 900,
    async charger(ctx) {
      const membres = await ctx.db.membership.findMany({ where: { organizationId: ctx.organizationId }, select: { userId: true }, take: 500 });
      const n = membres.length
        ? await ctx.db.loginEvent.count({ where: { userId: { in: membres.map((m) => m.userId) }, succes: false, createdAt: { gte: new Date(ctx.maintenant.getTime() - 7 * 24 * H) } } })
        : 0;
      return { genre: "chiffre", valeur: String(n), libelle: "refusées en 7 jours", ton: n >= 10 ? "alerte" : n >= 3 ? "attention" : "bon", lien: "/securite" };
    },
  },

  // ─── PERSO ─────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "divers.raccourcis",
    titre: "Mes raccourcis",
    description: "Jusqu'à 6 boutons vers mes pages du CRM préférées.",
    categorie: "perso", icone: "LayoutGrid", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 3600,
    options: [1, 2, 3, 4, 5, 6].map((i): OptionWidget => ({ cle: `page${i}`, libelle: `Raccourci ${i}`, type: "choix", defaut: ["/dashboard", "/projets", "/chat", "", "", ""][i - 1], choix: CHOIX_PAGES })),
    async charger(ctx, o) {
      const permis = pagesPermises(ctx.utilisateur.role);
      const vus = new Set<string>();
      const boutons = [1, 2, 3, 4, 5, 6]
        .map((i) => txt(o, `page${i}`))
        .filter((h) => h && permis.has(h) && !vus.has(h) && vus.add(h))
        .map((h) => ({ libelle: libellePage(h), lien: h }));
      return boutons.length ? { genre: "actions", boutons } : vide("Choisis tes pages dans les réglages du widget.");
    },
  },
  {
    id: "perso.lien-epingle",
    titre: "Lien épinglé",
    description: "Un gros bouton vers une page du CRM, avec le nom de mon choix.",
    categorie: "perso", icone: "Pin", roles: TOUS, tailles: ["petit", "moyen"], fraicheurS: 3600,
    options: [{ cle: "page", libelle: "Page", type: "choix", defaut: "/dashboard", choix: PAGES_CRM }, { cle: "nom", libelle: "Nom du bouton (facultatif)", type: "texte", defaut: "", max: 40 }],
    async charger(ctx, o) {
      const h = txt(o, "page", "/dashboard");
      if (!pagesPermises(ctx.utilisateur.role).has(h)) return vide("Cette page n'est pas permise pour ton rôle.");
      return { genre: "actions", boutons: [{ libelle: tronquer(txt(o, "nom"), 40) || libellePage(h), lien: h }] };
    },
  },
  {
    id: "perso.note",
    titre: "Note épinglée",
    description: "Un petit mot pour moi-même, toujours sous les yeux.",
    categorie: "perso", icone: "StickyNote", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 3600,
    options: [{ cle: "texte", libelle: "Note", type: "texte", defaut: "", max: 280 }],
    async charger(_ctx, o) {
      const t = txt(o, "texte").slice(0, 280).trim();
      return t ? { genre: "texte", texte: t } : vide("Écris ta note dans les réglages du widget.");
    },
  },
  {
    id: "perso.compte-a-rebours",
    titre: "Compte à rebours",
    description: "Le nombre de jours avant une date importante (vacances, livraison, fin de chantier…).",
    categorie: "perso", icone: "Hourglass", roles: TOUS, tailles: ["petit", "moyen"], fraicheurS: 3600,
    options: [{ cle: "titre", libelle: "Titre", type: "texte", defaut: "Vacances", max: 60 }, { cle: "date", libelle: "Date (AAAA-MM-JJ)", type: "texte", defaut: "", max: 10 }],
    async charger(ctx, o) {
      const date = txt(o, "date").trim();
      const titre = tronquer(txt(o, "titre", "Compte à rebours"), 60) || "Compte à rebours";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return vide("Choisis une date (AAAA-MM-JJ) dans les réglages.");
      const j = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${aujourdhuiQuebec(ctx.maintenant)}T00:00:00Z`)) / 86_400_000);
      if (j === 0) return { genre: "chiffre", valeur: "Aujourd'hui", libelle: titre, ton: "bon" };
      if (j < 0) return { genre: "chiffre", valeur: `${-j} j`, libelle: titre, sous: `passé depuis ${-j} jour${j < -1 ? "s" : ""}`, ton: "neutre" };
      return { genre: "chiffre", valeur: `${j} j`, libelle: titre, sous: `encore ${j} jour${j > 1 ? "s" : ""}`, ton: j <= 3 ? "attention" : "neutre" };
    },
  },
  {
    id: "perso.objectif",
    titre: "Mon objectif",
    description: "Une barre de progression vers un objectif que je fixe et mets à jour moi-même.",
    categorie: "perso", icone: "Target", roles: TOUS, tailles: ["petit", "moyen"], fraicheurS: 3600,
    options: [
      { cle: "titre", libelle: "Objectif", type: "texte", defaut: "Mon objectif", max: 60 },
      { cle: "valeur", libelle: "Où j'en suis", type: "nombre", defaut: 0, min: 0, max: 1_000_000_000 },
      { cle: "cible", libelle: "Cible", type: "nombre", defaut: 10, min: 1, max: 1_000_000_000 },
    ],
    async charger(_ctx, o) {
      const valeur = nb(o, "valeur", 0, 0, 1_000_000_000);
      const cible = nb(o, "cible", 10, 1, 1_000_000_000);
      return { genre: "progression", valeur, cible, libelle: tronquer(txt(o, "titre", "Mon objectif"), 60) || "Mon objectif", texte: `${valeur} sur ${cible}`, ton: valeur >= cible ? "bon" : "neutre" };
    },
  },
  {
    id: "perso.horloge",
    titre: "Date et heure",
    description: "La date du jour et l'heure de Québec.",
    categorie: "perso", icone: "Clock", roles: TOUS, tailles: ["petit", "moyen"], fraicheurS: 30,
    async charger(ctx) {
      const date = ctx.maintenant.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/Toronto" });
      return { genre: "texte", texte: heureQuebec(ctx.maintenant), sous: date.charAt(0).toUpperCase() + date.slice(1) };
    },
  },
  {
    id: "perso.citation",
    titre: "Pensée du jour",
    description: "Une phrase du métier qui change chaque jour.",
    categorie: "perso", icone: "Quote", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 3600,
    async charger(ctx) {
      const jour = aujourdhuiQuebec(ctx.maintenant);
      const n = Math.round((Date.parse(`${jour}T00:00:00Z`) - Date.parse(`${jour.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000);
      return { genre: "texte", texte: CITATIONS[n % CITATIONS.length] };
    },
  },
  {
    id: "perso.titre-section",
    titre: "Titre de section",
    description: "Un titre pour séparer et organiser les widgets de ma planche.",
    categorie: "perso", icone: "Heading", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 3600,
    options: [{ cle: "titre", libelle: "Titre", type: "texte", defaut: "Ma section", max: 60 }, { cle: "sous", libelle: "Sous-titre (facultatif)", type: "texte", defaut: "", max: 120 }],
    async charger(_ctx, o) {
      const sous = txt(o, "sous").slice(0, 120).trim();
      return { genre: "texte", texte: txt(o, "titre", "Ma section").slice(0, 60).trim() || "Ma section", ...(sous ? { sous } : {}) };
    },
  },
  {
    id: "perso.semaine",
    titre: "Ma semaine",
    description: "Le numéro de la semaine et les jours ouvrables qui restent (lundi au vendredi).",
    categorie: "perso", icone: "CalendarRange", roles: TOUS, tailles: ["petit"], fraicheurS: 3600,
    async charger(ctx) {
      const jour = aujourdhuiQuebec(ctx.maintenant);
      const lundi = lundiDe(jour);
      const reste = Math.max(0, 5 - Math.round((Date.parse(`${jour}T00:00:00Z`) - Date.parse(`${lundi}T00:00:00Z`)) / 86_400_000));
      // Semaine ISO : celle du jeudi de la semaine.
      const jeudi = new Date(`${decalerJour(lundi, 3)}T00:00:00Z`);
      const an = Date.UTC(jeudi.getUTCFullYear(), 0, 1);
      const num = Math.floor((jeudi.getTime() - an) / (7 * 86_400_000)) + 1;
      return { genre: "chiffre", valeur: `Semaine ${num}`, libelle: reste ? `${reste} jour${reste > 1 ? "s" : ""} ouvrable${reste > 1 ? "s" : ""} à faire` : "C'est la fin de semaine !" };
    },
  },
  {
    id: "perso.mes-taches",
    titre: "Mes tâches perso",
    description: "Mes tâches qui ne sont liées à aucun projet, client ou lead, par échéance.",
    categorie: "perso", icone: "CheckSquare", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 120,
    options: [optLignes(5)],
    async charger(ctx, o, taille) {
      const moi = ctx.utilisateur.id;
      const taches = await ctx.db.todo.findMany({
        where: { statut: { in: ["A_FAIRE", "EN_COURS"] }, projectId: null, leadId: null, clientId: null, OR: [{ assignedToId: moi }, { assignations: { some: { userId: moi } } }] },
        orderBy: [{ echeance: "asc" }, { createdAt: "asc" }],
        take: lignesPour(o, taille) + 1,
        select: { id: true, titre: true, echeance: true, priorite: true },
      });
      if (!taches.length) return vide("Aucune tâche perso.", "/taches");
      const n = lignesPour(o, taille);
      const aujourdhui = debutJourQuebec(aujourdhuiQuebec(ctx.maintenant));
      return liste(
        taches.slice(0, n).map((t) => ({
          titre: tronquer(t.titre, 50),
          ...(t.echeance ? { valeur: jourCourtQuebec(t.echeance) } : {}),
          ...(t.echeance && t.echeance < aujourdhui ? { ton: "alerte" as Ton, sous: "En retard" } : t.priorite === "HAUTE" ? { ton: "attention" as Ton, sous: "Priorité haute" } : {}),
          lien: "/taches",
        })),
        "/taches",
        taches.length > n ? 1 : 0,
      );
    },
  },
];
