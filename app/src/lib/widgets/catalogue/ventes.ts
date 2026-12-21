/**
 * Widgets VENTES (vague 18) : leads, rendez-vous, soumissions. Lecture seule par `ctx.db`, 1 à 3 requêtes chacun.
 *
 * Accès : le bureau (SUPERADMIN, ADMIN, OFFICE) voit tout. CHARGE_PROJET n'a que les widgets de RDV et « Mes leads »,
 * toujours limités à CE QUI LUI EST ASSIGNÉ et sans lien (il n'a pas les pages /leads ni /agenda). Montants : bureau
 * seulement (ceux qui voient déjà /devis). Jamais de téléphone ni de courriel : prénom + ville au plus.
 *
 * Règles réutilisées : boîte « À répondre » (lib/messages/boite-logique), soumissions à signer (lib/soumissions/a-signer),
 * fiches qui traînent (lib/tableau-bord/regles), délais (lib/rendement/delais, indicateurs), prochain pas (lib/leads).
 */
import type { LeadSource, LeadStage, Prisma, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget, DonneesWidget, LigneWidget, OptionWidget, TailleWidget, Ton } from "../types";
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, finJourQuebec, lundiDe, partiesQuebec } from "@/lib/fuseau-quebec";
import { CANAL_TRAITE_LEAD, adresseBoite, comparerFils, dureeEnMots, estARepondre, estDesabonne, niveauAttente } from "@/lib/messages/boite-logique";
import { LIBELLE_MOTIF, ORDRE_MOTIF, classer, filtreASigner, type Motif } from "@/lib/soumissions/a-signer";
import { ETAPES_COMPTEUR, LIBELLE_ETAPE, SEUILS_DEFAUT, debutEtape, joursDepuis, traine } from "@/lib/tableau-bord/regles";
import { delaiVisiteSoumissionJours, finDeVisite, mediane } from "@/lib/rendement/delais";
import { minutesOuvrables, SEUIL_PREMIER_APPEL_MIN } from "@/lib/rendement/heures-ouvrables";
import { tauxConclusion90j } from "@/lib/rendement/indicateurs";
import { ETAPES_SANS_PROCHAIN_PAS, quandLisible, titreTache } from "@/lib/leads/prochain-pas";
import { typeRdvDe } from "@/lib/leads/rdv-types";
import { lireDetails } from "@/lib/leads/details";
import { leadSourceLabel, leadStageLabel } from "@/lib/labels";

// ── Aides du catalogue ventes ─────────────────────────────────────────────────────────────────────────────────────

const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];
const BUREAU_ET_CP: Role[] = [...BUREAU, "CHARGE_PROJET"];
const JOUR = 86_400_000;
type Opts = Record<string, string | number | boolean>;

export const estBureau = (ctx: CtxWidget): boolean => BUREAU.includes(ctx.utilisateur.role);
/** Lien seulement pour le bureau (CHARGE_PROJET n'a pas les pages de ventes). */
const lien = (ctx: CtxWidget, chemin: string): string | undefined => (estBureau(ctx) ? chemin : undefined);

/** « Les miens » forcé pour CHARGE_PROJET ; sinon l'option `portee` (défaut donné). */
export function lesMiens(ctx: CtxWidget, o: Opts, defaut: "miens" | "tous" = "tous"): boolean {
  if (!estBureau(ctx)) return true;
  return (o.portee ?? defaut) === "miens";
}

export function nombre(o: Opts, cle: string, defaut: number, min = 1, max = 365): number {
  const n = Number(o[cle]);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : defaut;
}

/** Lignes rendues : 12 au plus ; défaut selon la taille. */
export function nbLignes(o: Opts, taille: TailleWidget): number {
  const d = taille === "petit" ? 3 : taille === "moyen" ? 5 : 10;
  return nombre(o, "lignes", d, 1, 12);
}

/** Enlève courriels et numéros de téléphone d'un texte libre (titres de tâches, noms saisis). */
export function sansCoordonnees(t: string): string {
  return t
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "…")
    .replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, "…")
    .trim();
}

/** Prénom seul (premier mot du nom de la fiche), jamais de coordonnées. */
export function prenom(nom: string | null | undefined): string {
  const p = sansCoordonnees(nom ?? "").split(/\s+/).find((m) => /\p{L}/u.test(m));
  return p ? p.replace(/[,;:]+$/, "") : "Client";
}

export const quiEtOu = (nom: string | null | undefined, ville?: string | null): string => (ville ? `${prenom(nom)} · ${ville}` : prenom(nom));

export const argent = (n: number): string => `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 0 }).format(Math.round(n))} $`;

const OPT_LIGNES: OptionWidget = { cle: "lignes", libelle: "Nombre de lignes", type: "nombre", defaut: 5, min: 1, max: 12 };
const OPT_PORTEE = (defaut: "miens" | "tous" = "tous"): OptionWidget => ({
  cle: "portee", libelle: "Quels leads", type: "choix", defaut, choix: [{ valeur: "tous", libelle: "Tous" }, { valeur: "miens", libelle: "Les miens" }],
});
const OPT_PERIODE: OptionWidget = {
  cle: "periode", libelle: "Période", type: "choix", defaut: "semaine",
  choix: [{ valeur: "jour", libelle: "Aujourd'hui" }, { valeur: "semaine", libelle: "Cette semaine" }, { valeur: "mois", libelle: "Ce mois-ci" }],
};
const OPT_MONTANT: OptionWidget = { cle: "montant", libelle: "Afficher les montants (avant taxes)", type: "bascule", defaut: true };

export type Periode = "jour" | "semaine" | "mois";
export const lirePeriode = (v: unknown, defaut: Periode = "semaine"): Periode => (v === "jour" || v === "semaine" || v === "mois" ? v : defaut);

/** Bornes de la période en cours (heure de Québec) et de la précédente de même genre. */
export function bornes(p: Periode, maintenant: Date): { debut: Date; fin: Date; debutPrec: Date; nom: string; nomPrec: string } {
  const auj = aujourdhuiQuebec(maintenant);
  if (p === "jour") return { debut: debutJourQuebec(auj), fin: finJourQuebec(auj), debutPrec: debutJourQuebec(decalerJour(auj, -1)), nom: "aujourd'hui", nomPrec: "hier" };
  if (p === "semaine") {
    const lundi = lundiDe(auj);
    return { debut: debutJourQuebec(lundi), fin: finJourQuebec(decalerJour(lundi, 6)), debutPrec: debutJourQuebec(decalerJour(lundi, -7)), nom: "cette semaine", nomPrec: "la semaine passée" };
  }
  const { annee, mois } = partiesQuebec(maintenant);
  const premier = (a: number, m: number) => new Date(Date.UTC(a, m - 1, 1)).toISOString().slice(0, 10);
  return {
    debut: debutJourQuebec(premier(annee, mois)), fin: debutJourQuebec(premier(annee, mois + 1)), debutPrec: debutJourQuebec(premier(annee, mois - 1)),
    nom: "ce mois-ci", nomPrec: "le mois passé",
  };
}

function tendance(actuel: number, avant: number, nomPrec: string): { sens: "hausse" | "baisse" | "stable"; texte: string } {
  return { sens: actuel > avant ? "hausse" : actuel < avant ? "baisse" : "stable", texte: `${avant} ${nomPrec}` };
}

function liste(lignes: LigneWidget[], max: number, vide: string, lienTout?: string): DonneesWidget {
  if (!lignes.length) return { genre: "vide", message: vide, lien: lienTout };
  return { genre: "liste", lignes: lignes.slice(0, max), lien: lienTout, plus: lignes.length > max ? lignes.length - max : undefined };
}

const heure = (d: Date): string => {
  const p = partiesQuebec(d);
  return p.minute ? `${p.heure} h ${String(p.minute).padStart(2, "0")}` : `${p.heure} h`;
};

const ETAPES_FERMEES: LeadStage[] = [...ETAPES_SANS_PROCHAIN_PAS];

// ── Lectures partagées ────────────────────────────────────────────────────────────────────────────────────────────

/** Rendez-vous non annulés de [debut, fin[ ; « miens » = assignés à moi, ou au lead qui m'est assigné. */
async function lireRdv(ctx: CtxWidget, debut: Date, fin: Date, miens: boolean, take: number) {
  const moi = ctx.utilisateur.id;
  const where: Prisma.AppointmentWhereInput = {
    dateHeure: { gte: debut, lt: fin },
    statut: { not: "ANNULE" },
    ...(miens ? { OR: [{ assigneeId: moi }, { assigneeId: null, lead: { assignedToId: moi } }] } : {}),
  };
  return ctx.db.appointment.findMany({
    where, orderBy: { dateHeure: "asc" }, take,
    select: { id: true, leadId: true, dateHeure: true, type: true, statut: true, lead: { select: { title: true, city: true } } },
  });
}

export interface ASigner { id: string; numero: string; qui: string; sousTotal: number; envoyeeLe: Date | null; vues: number; derniereVue: Date | null; motif: Motif | null }

/** Soumissions envoyées non signées (même filtre et même classement que /devis/a-signer), 3 requêtes. */
export async function lireASigner(ctx: CtxWidget): Promise<ASigner[]> {
  const quotes = await ctx.db.quote.findMany({
    where: filtreASigner(), take: 200,
    select: { id: true, numero: true, sousTotal: true, lead: { select: { title: true } }, client: { select: { name: true } } },
  });
  if (!quotes.length) return [];
  const ids = quotes.map((q) => q.id);
  const [envois, vues] = await Promise.all([
    ctx.db.soumission.findMany({ where: { quoteId: { in: ids } }, select: { quoteId: true, envoyeeAt: true } }),
    ctx.db.vueSoumission.groupBy({ by: ["quoteId"], where: { quoteId: { in: ids } }, _count: { _all: true }, _max: { createdAt: true } }),
  ]);
  const envoi = new Map<string, Date>();
  for (const e of envois) {
    if (!e.quoteId || !e.envoyeeAt) continue;
    const d = envoi.get(e.quoteId);
    if (!d || e.envoyeeAt > d) envoi.set(e.quoteId, e.envoyeeAt);
  }
  const vue = new Map(vues.map((v) => [v.quoteId, { n: v._count._all, der: v._max.createdAt }]));
  return quotes
    .map((q) => {
      const v = vue.get(q.id);
      const envoyeeLe = envoi.get(q.id) ?? null;
      return {
        id: q.id, numero: q.numero, qui: prenom(q.lead?.title ?? q.client?.name), sousTotal: Number(q.sousTotal), envoyeeLe,
        vues: v?.n ?? 0, derniereVue: v?.der ?? null,
        motif: classer({ envoyeeLe, vues: v?.n ?? 0, derniereVue: v?.der ?? null }, ctx.maintenant),
      };
    })
    .sort((a, b) => ORDRE_MOTIF[a.motif ?? "AUCUN"] - ORDRE_MOTIF[b.motif ?? "AUCUN"] || (b.derniereVue?.getTime() ?? 0) - (a.derniereVue?.getTime() ?? 0));
}

function ligneASigner(ctx: CtxWidget, s: ASigner, montant: boolean): LigneWidget {
  const jours = s.envoyeeLe ? Math.floor((ctx.maintenant.getTime() - s.envoyeeLe.getTime()) / JOUR) : null;
  const detail = [s.motif ? LIBELLE_MOTIF[s.motif] : null, jours !== null ? `envoyée il y a ${jours} j` : null, s.vues ? `${s.vues} ouverture${s.vues > 1 ? "s" : ""}` : null];
  return {
    titre: `${s.numero} · ${s.qui}`,
    sous: detail.filter(Boolean).join(" · "),
    valeur: montant ? argent(s.sousTotal) : undefined,
    ton: s.motif === "CHAUDE" ? "bon" : s.motif === "DECISION" ? "alerte" : s.motif === "PAS_OUVERTE" ? "attention" : "neutre",
    lien: `/devis/${s.id}`,
  };
}

/** Widget de liste des soumissions à signer, avec ou sans filtre de motif. */
function widgetASigner(d: { id: string; titre: string; description: string; icone: string; motif: Motif | null; vide: string }): DefinitionWidget {
  return {
    id: d.id, titre: d.titre, description: d.description, categorie: "ventes", icone: d.icone, roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_MONTANT], fraicheurS: 300,
    charger: async (ctx, o, taille) => {
      const toutes = await lireASigner(ctx);
      const l = d.motif ? toutes.filter((s) => s.motif === d.motif) : toutes;
      if (taille === "petit") {
        const chaudes = toutes.filter((s) => s.motif === "CHAUDE").length;
        return {
          genre: "chiffre", valeur: String(l.length), libelle: d.titre.toLowerCase(), lien: "/devis/a-signer",
          sous: d.motif ? undefined : chaudes ? `${chaudes} ouverte${chaudes > 1 ? "s" : ""} plusieurs fois` : undefined,
          ton: l.length ? (d.motif === "DECISION" ? "alerte" : "attention") : "bon",
        };
      }
      return liste(l.map((s) => ligneASigner(ctx, s, o.montant !== false)), nbLignes(o, taille), d.vide, "/devis/a-signer");
    },
  };
}

/** Leads d'une étape, avec le temps passé dans l'étape et l'alerte « traîne » du tableau de bord. */
function widgetEtape(d: { id: string; titre: string; description: string; icone: string; stage: LeadStage; vide: string }): DefinitionWidget {
  return {
    id: d.id, titre: d.titre, description: d.description, categorie: "ventes", icone: d.icone, roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE()], fraicheurS: 300,
    charger: async (ctx, o, taille) => {
      const leads = await ctx.db.lead.findMany({
        where: { archivedAt: null, stage: d.stage, ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}) },
        take: 200,
        select: {
          id: true, title: true, city: true, stage: true, rdvAt: true, createdAt: true,
          etapesHistorique: { orderBy: { le: "desc" }, take: 1, select: { le: true } },
          appointments: { orderBy: { dateHeure: "desc" }, take: 5, select: { dateHeure: true, dureeMin: true, statut: true } },
        },
      });
      const lignes = leads
        .map((l) => {
          const depuis = debutEtape(l.etapesHistorique[0]?.le ?? null, null, l.createdAt);
          const finVisite = l.stage === "SOUMISSION_A_FAIRE" ? finDeVisite(l.appointments, l.rdvAt, ctx.maintenant) : null;
          const raison = traine({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: null, finVisite }, ctx.maintenant);
          const jours = joursDepuis(finVisite ?? depuis, ctx.maintenant);
          return { jours, ligne: { titre: quiEtOu(l.title, l.city), sous: raison ?? (finVisite ? `visite il y a ${jours} j` : `${jours} j dans l'étape`), ton: (raison ? "alerte" : "neutre") as Ton, lien: `/leads/${l.id}` } };
        })
        .sort((a, b) => b.jours - a.jours)
        .map((x) => x.ligne);
      if (taille === "petit") {
        const retard = lignes.filter((l) => l.ton === "alerte").length;
        return { genre: "chiffre", valeur: String(lignes.length), libelle: d.titre.toLowerCase(), sous: retard ? `${retard} en retard` : undefined, ton: retard ? "alerte" : "neutre", lien: "/leads" };
      }
      return liste(lignes, nbLignes(o, taille), d.vide, "/leads");
    },
  };
}

// ── Catalogue ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const WIDGETS_VENTES: DefinitionWidget[] = [
  {
    id: "ventes.a-repondre",
    titre: "À répondre",
    description: "Leads qui ont écrit en dernier et attendent une réponse (même règle que la boîte « À répondre »).",
    categorie: "ventes", icone: "MessageSquareReply", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], fraicheurS: 60,
    options: [
      OPT_LIGNES, OPT_PORTEE(),
      { cle: "canal", libelle: "Canal", type: "choix", defaut: "tous", choix: [{ valeur: "tous", libelle: "Tous" }, { valeur: "texto", libelle: "Textos" }, { valeur: "courriel", libelle: "Courriels" }] },
      { cle: "jours", libelle: "Messages reçus depuis (jours)", type: "nombre", defaut: 90, min: 1, max: 365 },
    ],
    charger: async (ctx, o, taille) => {
      const depuis = new Date(ctx.maintenant.getTime() - nombre(o, "jours", 90) * JOUR);
      const leads = await ctx.db.lead.findMany({
        where: {
          archivedAt: null, optOut: false, engagementStatus: { not: "OPT_OUT" },
          messages: { some: { direction: "INBOUND", createdAt: { gte: depuis } } },
          ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}),
        },
        orderBy: { updatedAt: "desc" }, take: 300,
        select: { id: true, title: true, city: true, optOut: true, engagementStatus: true, messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { direction: true, channel: true, createdAt: true } } },
      });
      const traites = leads.length
        ? await ctx.db.messageTraite.findMany({ where: { canal: CANAL_TRAITE_LEAD, refId: { in: leads.map((l) => l.id) } }, select: { refId: true, traiteLe: true } })
        : [];
      const traite = new Map(traites.map((t) => [t.refId, t.traiteLe]));
      const canal = String(o.canal ?? "tous");
      const fils = leads
        .flatMap((l) => (l.messages[0] ? [{ l, d: l.messages[0] }] : []))
        .filter(({ l, d }) => estARepondre({ dernierSens: d.direction, dernierLe: d.createdAt, traiteLe: traite.get(l.id) ?? null, archive: false, desabonne: estDesabonne(l) }))
        .filter(({ d }) => canal === "tous" || (canal === "courriel" ? d.channel === "EMAIL" : d.channel !== "EMAIL"))
        .sort((a, b) => comparerFils({ engagementStatus: a.l.engagementStatus, recuLe: a.d.createdAt, dernierLe: a.d.createdAt }, { engagementStatus: b.l.engagementStatus, recuLe: b.d.createdAt, dernierLe: b.d.createdAt }));
      if (taille === "petit") {
        const rouges = fils.filter(({ d }) => niveauAttente(d.createdAt, ctx.maintenant) === "rouge").length;
        return { genre: "chiffre", valeur: String(fils.length), libelle: "à répondre", sous: rouges ? `${rouges} attendent depuis plus de 2 h` : undefined, ton: rouges ? "alerte" : fils.length ? "attention" : "bon", lien: "/messages" };
      }
      return liste(
        fils.map(({ l, d }) => {
          const n = niveauAttente(d.createdAt, ctx.maintenant);
          return {
            titre: quiEtOu(l.title, l.city),
            sous: `${d.channel === "EMAIL" ? "Courriel" : "Texto"}${l.engagementStatus === "HANDOFF" ? " · repris par l'équipe" : ""}`,
            valeur: dureeEnMots(d.createdAt, ctx.maintenant),
            ton: n === "rouge" ? "alerte" : n === "orange" ? "attention" : "neutre",
            lien: adresseBoite({ lead: l.id }),
          } satisfies LigneWidget;
        }),
        nbLignes(o, taille), "Personne n'attend de réponse.", "/messages",
      );
    },
  },
  {
    id: "ventes.rdv-du-jour",
    titre: "Rendez-vous du jour",
    description: "Les rendez-vous de lead d'aujourd'hui (appels et visites), dans l'ordre de la journée.",
    categorie: "ventes", icone: "CalendarClock", roles: BUREAU_ET_CP, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE("miens")], fraicheurS: 120,
    charger: async (ctx, o, taille) => {
      const auj = aujourdhuiQuebec(ctx.maintenant);
      const rdvs = await lireRdv(ctx, debutJourQuebec(auj), finJourQuebec(auj), lesMiens(ctx, o, "miens"), 30);
      if (taille === "petit") {
        const prochain = rdvs.find((r) => r.dateHeure >= ctx.maintenant);
        return { genre: "chiffre", valeur: String(rdvs.length), libelle: "rendez-vous aujourd'hui", sous: prochain ? `prochain à ${heure(prochain.dateHeure)}` : undefined, lien: lien(ctx, "/agenda") };
      }
      return liste(
        rdvs.map((r) => ({
          titre: quiEtOu(r.lead.title, r.lead.city),
          sous: typeRdvDe(r.type) === "appel" ? "Appel" : "Visite",
          valeur: heure(r.dateHeure),
          ton: r.dateHeure < ctx.maintenant ? "neutre" : "bon",
          lien: lien(ctx, `/leads/${r.leadId}`),
        })),
        nbLignes(o, taille), "Aucun rendez-vous aujourd'hui.", lien(ctx, "/agenda"),
      );
    },
  },
  widgetASigner({
    id: "ventes.soumissions-a-signer", titre: "Soumissions à signer", icone: "FileSignature", motif: null,
    description: "Soumissions envoyées pas encore signées, classées par ce qu'il faut faire (à appeler, jamais ouverte, décision).",
    vide: "Aucune soumission en attente de signature.",
  }),
  {
    id: "ventes.nouveaux-leads",
    titre: "Nouveaux leads",
    description: "Combien de leads sont entrés aujourd'hui, cette semaine ou ce mois-ci, comparé à la période d'avant.",
    categorie: "ventes", icone: "UserPlus", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen"], options: [OPT_PERIODE], fraicheurS: 300,
    charger: async (ctx, o) => {
      const b = bornes(lirePeriode(o.periode), ctx.maintenant);
      const [n, avant] = await Promise.all([
        ctx.db.lead.count({ where: { createdAt: { gte: b.debut, lt: b.fin } } }),
        ctx.db.lead.count({ where: { createdAt: { gte: b.debutPrec, lt: b.debut } } }),
      ]);
      return { genre: "chiffre", valeur: String(n), libelle: `nouveaux leads ${b.nom}`, tendance: tendance(n, avant, b.nomPrec), lien: "/leads" };
    },
  },
  {
    id: "ventes.a-appeler",
    titre: "Leads à rappeler",
    description: "Tâches de suivi de lead dues aujourd'hui ou en retard (le prochain pas qui t'attend).",
    categorie: "ventes", icone: "PhoneCall", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE("miens")], fraicheurS: 120,
    charger: async (ctx, o, taille) => {
      const fin = finJourQuebec(aujourdhuiQuebec(ctx.maintenant));
      const moi = ctx.utilisateur.id;
      const taches = await ctx.db.todo.findMany({
        where: {
          statut: { not: "FAIT" }, leadId: { not: null },
          lead: { archivedAt: null, stage: { notIn: ETAPES_FERMEES } },
          OR: [{ echeance: null }, { echeance: { lt: fin } }],
          ...(lesMiens(ctx, o, "miens") ? { AND: [{ OR: [{ assignedToId: moi }, { assignations: { some: { userId: moi } } }] }] } : {}),
        },
        orderBy: [{ echeance: "asc" }, { createdAt: "asc" }], take: 100,
        select: { id: true, titre: true, echeance: true, leadId: true, lead: { select: { title: true, city: true } } },
      });
      const debutAuj = debutJourQuebec(aujourdhuiQuebec(ctx.maintenant));
      if (taille === "petit") {
        const retard = taches.filter((t) => t.echeance && t.echeance < debutAuj).length;
        return { genre: "chiffre", valeur: String(taches.length), libelle: "leads à rappeler", sous: retard ? `${retard} en retard` : undefined, ton: retard ? "alerte" : taches.length ? "attention" : "bon", lien: "/taches" };
      }
      return liste(
        taches.map((t) => ({
          titre: sansCoordonnees(titreTache(t.titre)).slice(0, 80),
          sous: quiEtOu(t.lead?.title, t.lead?.city),
          valeur: t.echeance ? quandLisible(t.echeance, ctx.maintenant, false) : "maintenant",
          ton: t.echeance && t.echeance < debutAuj ? "alerte" : "attention",
          lien: `/leads/${t.leadId}`,
        })),
        nbLignes(o, taille), "Aucun rappel dû. Bravo !", "/taches",
      );
    },
  },
  {
    id: "ventes.premier-appel",
    titre: "Nouveaux leads pas encore appelés",
    description: "Leads « Nouveau » des 7 derniers jours sans premier appel, le plus ancien d'abord. Rouge après 5 minutes ouvrables.",
    categorie: "ventes", icone: "PhoneIncoming", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE()], fraicheurS: 60,
    charger: async (ctx, o, taille) => {
      const leads = await ctx.db.lead.findMany({
        where: {
          stage: "NOUVEAU", archivedAt: null, premierAppelLe: null, createdAt: { gte: new Date(ctx.maintenant.getTime() - 7 * JOUR) },
          ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}),
        },
        orderBy: { createdAt: "asc" }, take: 50, select: { id: true, title: true, city: true, createdAt: true },
      });
      const lignes: LigneWidget[] = leads.map((l) => ({
        titre: quiEtOu(l.title, l.city), valeur: dureeEnMots(l.createdAt, ctx.maintenant),
        ton: minutesOuvrables(l.createdAt, ctx.maintenant) > SEUIL_PREMIER_APPEL_MIN ? "alerte" : "attention", lien: `/leads/${l.id}`,
      }));
      if (taille === "petit") return { genre: "chiffre", valeur: String(leads.length), libelle: "à appeler", sous: leads[0] ? `le plus ancien attend depuis ${dureeEnMots(leads[0].createdAt, ctx.maintenant)}` : undefined, ton: leads.length ? "alerte" : "bon", lien: "/leads" };
      return liste(lignes, nbLignes(o, taille), "Tous les nouveaux leads ont été appelés.", "/leads");
    },
  },
  {
    id: "ventes.leads-par-etape",
    titre: "Leads par étape",
    description: "Combien de leads ouverts dans chaque colonne du tableau des leads.",
    categorie: "ventes", icone: "Columns3", roles: BUREAU, fonction: "crm",
    tailles: ["moyen", "grand"], options: [OPT_PORTEE()], fraicheurS: 300,
    charger: async (ctx, o) => {
      const g = await ctx.db.lead.groupBy({ by: ["stage"], where: { archivedAt: null, stage: { in: ETAPES_COMPTEUR }, ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}) }, _count: { _all: true } });
      const n = new Map(g.map((x) => [x.stage, x._count._all]));
      const parts = ETAPES_COMPTEUR.filter((s) => n.get(s)).map((s) => ({ etiquette: LIBELLE_ETAPE[s] ?? leadStageLabel[s], valeur: n.get(s)! }));
      if (!parts.length) return { genre: "vide", message: "Aucun lead ouvert.", lien: "/leads" };
      return { genre: "repartition", parts, libelle: `${parts.reduce((t, p) => t + p.valeur, 0)} leads ouverts`, lien: "/leads" };
    },
  },
  {
    id: "ventes.leads-qui-trainent",
    titre: "Leads qui traînent",
    description: "Leads restés trop longtemps dans leur colonne (mêmes délais que le tableau de bord), le plus vieux d'abord.",
    categorie: "ventes", icone: "Hourglass", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE()], fraicheurS: 600,
    charger: async (ctx, o, taille) => {
      const etapes = [...(Object.keys(SEUILS_DEFAUT) as LeadStage[]), "RDV_BOOKE" as LeadStage];
      const leads = await ctx.db.lead.findMany({
        where: { archivedAt: null, stage: { in: etapes }, ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}) },
        take: 300,
        select: {
          id: true, title: true, city: true, stage: true, rdvAt: true, createdAt: true,
          etapesHistorique: { orderBy: { le: "desc" }, take: 1, select: { le: true } },
          appointments: { orderBy: { dateHeure: "desc" }, take: 5, select: { dateHeure: true, dureeMin: true, statut: true } },
        },
      });
      const trainent = leads
        .map((l) => {
          const depuis = debutEtape(l.etapesHistorique[0]?.le ?? null, null, l.createdAt);
          const finVisite = l.stage === "SOUMISSION_A_FAIRE" ? finDeVisite(l.appointments, l.rdvAt, ctx.maintenant) : null;
          return { l, depuis, raison: traine({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: null, finVisite }, ctx.maintenant) };
        })
        .filter((x) => x.raison)
        .sort((a, b) => a.depuis.getTime() - b.depuis.getTime());
      if (taille === "petit") return { genre: "chiffre", valeur: String(trainent.length), libelle: "leads qui traînent", ton: trainent.length ? "alerte" : "bon", lien: "/leads" };
      return liste(
        trainent.map(({ l, raison }) => ({ titre: quiEtOu(l.title, l.city), sous: `${LIBELLE_ETAPE[l.stage] ?? leadStageLabel[l.stage]} · ${raison}`, ton: "alerte", lien: `/leads/${l.id}` })),
        nbLignes(o, taille), "Aucun lead ne traîne.", "/leads",
      );
    },
  },
  {
    id: "ventes.chrono-reponse",
    titre: "Délai du premier appel",
    description: "Temps médian (heures ouvrables, 8 h à 20 h) entre l'arrivée d'un lead et le premier appel. Porte-à-porte exclu.",
    categorie: "ventes", icone: "Timer", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen"], fraicheurS: 900,
    options: [{ cle: "jours", libelle: "Leads des derniers (jours)", type: "choix", defaut: "30", choix: [{ valeur: "7", libelle: "7 jours" }, { valeur: "30", libelle: "30 jours" }, { valeur: "90", libelle: "90 jours" }] }],
    charger: async (ctx, o) => {
      const jours = nombre(o, "jours", 30, 1, 365);
      const leads = await ctx.db.lead.findMany({
        where: { archivedAt: null, createdAt: { gte: new Date(ctx.maintenant.getTime() - jours * JOUR) }, OR: [{ source: null }, { source: { not: "PORTE_A_PORTE" } }] },
        take: 2000, select: { createdAt: true, premierAppelLe: true },
      });
      const appels = leads.filter((l) => l.premierAppelLe).map((l) => minutesOuvrables(l.createdAt, l.premierAppelLe!));
      const med = mediane(appels);
      if (med === null) return { genre: "vide", message: `Aucun lead appelé dans les ${jours} derniers jours.` };
      const vite = appels.filter((m) => m <= SEUIL_PREMIER_APPEL_MIN).length;
      return {
        genre: "chiffre", valeur: med < 60 ? `${Math.round(med)} min` : `${Math.round((med / 60) * 10) / 10} h`, libelle: "médiane du premier appel",
        sous: `${appels.length} appelés sur ${leads.length} · ${vite} en ${SEUIL_PREMIER_APPEL_MIN} min ou moins`,
        ton: med <= SEUIL_PREMIER_APPEL_MIN ? "bon" : med <= 60 ? "attention" : "alerte", lien: "/rendement",
      };
    },
  },
  {
    id: "ventes.rdv-semaine",
    titre: "Rendez-vous des 7 prochains jours",
    description: "Les rendez-vous de lead à venir cette semaine, jour par jour.",
    categorie: "ventes", icone: "CalendarDays", roles: BUREAU_ET_CP, fonction: "crm",
    tailles: ["moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE("miens"), { cle: "jours", libelle: "Nombre de jours", type: "nombre", defaut: 7, min: 1, max: 31 }], fraicheurS: 300,
    charger: async (ctx, o, taille) => {
      const fin = finJourQuebec(decalerJour(aujourdhuiQuebec(ctx.maintenant), nombre(o, "jours", 7, 1, 31) - 1));
      const rdvs = await lireRdv(ctx, ctx.maintenant, fin, lesMiens(ctx, o, "miens"), 60);
      return liste(
        rdvs.map((r) => ({ titre: quiEtOu(r.lead.title, r.lead.city), sous: typeRdvDe(r.type) === "appel" ? "Appel" : "Visite", valeur: quandLisible(r.dateHeure, ctx.maintenant), lien: lien(ctx, `/leads/${r.leadId}`) })),
        nbLignes(o, taille), "Aucun rendez-vous à venir.", lien(ctx, "/agenda"),
      );
    },
  },
  {
    id: "ventes.rdv-a-regler",
    titre: "RDV à régler",
    description: "Leads « RDV booké » sans date, ou dont le rendez-vous est passé sans que la fiche avance.",
    categorie: "ventes", icone: "CalendarX", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE()], fraicheurS: 600,
    charger: async (ctx, o, taille) => {
      const leads = await ctx.db.lead.findMany({
        where: { archivedAt: null, stage: "RDV_BOOKE", OR: [{ rdvAt: null }, { rdvAt: { lt: new Date(ctx.maintenant.getTime() - JOUR / 2) } }], ...(lesMiens(ctx, o) ? { assignedToId: ctx.utilisateur.id } : {}) },
        orderBy: { rdvAt: "asc" }, take: 100, select: { id: true, title: true, city: true, rdvAt: true, createdAt: true },
      });
      const lignes: LigneWidget[] = leads.map((l) => ({ titre: quiEtOu(l.title, l.city), sous: traine({ stage: "RDV_BOOKE", depuis: l.createdAt, rdvAt: l.rdvAt, rappelLe: null }, ctx.maintenant) ?? "", ton: l.rdvAt ? "attention" : "alerte", lien: `/leads/${l.id}` }));
      if (taille === "petit") return { genre: "chiffre", valeur: String(lignes.length), libelle: "RDV à régler", ton: lignes.length ? "attention" : "bon", lien: "/leads" };
      return liste(lignes, nbLignes(o, taille), "Tous les RDV bookés ont une date à venir.", "/leads");
    },
  },
  widgetEtape({
    id: "ventes.soumissions-a-faire", titre: "Soumissions à faire", icone: "FilePen", stage: "SOUMISSION_A_FAIRE",
    description: "Visites faites dont la soumission n'est pas encore envoyée, la plus vieille visite d'abord (rouge après 72 h).",
    vide: "Aucune soumission à préparer.",
  }),
  widgetASigner({
    id: "ventes.soumissions-chaudes", titre: "Soumissions chaudes", icone: "Flame", motif: "CHAUDE",
    description: "Ouvertes au moins 2 fois cette semaine sans signature : le client hésite, c'est le moment d'appeler.",
    vide: "Aucune soumission ouverte plusieurs fois cette semaine.",
  }),
  widgetASigner({
    id: "ventes.soumissions-non-ouvertes", titre: "Soumissions jamais ouvertes", icone: "MailQuestion", motif: "PAS_OUVERTE",
    description: "Envoyées il y a 3 jours ou plus et jamais ouvertes : vérifier que le client les a bien reçues.",
    vide: "Toutes les soumissions envoyées ont été ouvertes.",
  }),
  widgetASigner({
    id: "ventes.decisions-a-obtenir", titre: "Décisions à obtenir", icone: "Scale", motif: "DECISION",
    description: "Soumissions envoyées depuis 14 jours ou plus, relances terminées : obtenir un oui, un plus tard ou un non.",
    vide: "Aucune soumission n'attend de décision.",
  }),
  {
    id: "ventes.valeur-a-signer",
    titre: "Valeur en attente de signature",
    description: "Total avant taxes des soumissions envoyées pas encore signées.",
    categorie: "ventes", icone: "BadgeDollarSign", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen"], fraicheurS: 600,
    charger: async (ctx) => {
      const l = await lireASigner(ctx);
      if (!l.length) return { genre: "vide", message: "Aucune soumission en attente de signature.", lien: "/devis/a-signer" };
      const chaudes = l.filter((s) => s.motif === "CHAUDE");
      return {
        genre: "chiffre", valeur: argent(l.reduce((t, s) => t + s.sousTotal, 0)), libelle: `${l.length} soumission${l.length > 1 ? "s" : ""} à signer (avant taxes)`,
        sous: chaudes.length ? `dont ${argent(chaudes.reduce((t, s) => t + s.sousTotal, 0))} chaudes` : undefined, lien: "/devis/a-signer",
      };
    },
  },
  {
    id: "ventes.signees-periode",
    titre: "Soumissions signées",
    description: "Nombre de soumissions signées ce mois-ci (ou cette semaine), avec le montant avant taxes.",
    categorie: "ventes", icone: "FileCheck2", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen"], options: [{ ...OPT_PERIODE, defaut: "mois" } as OptionWidget, OPT_MONTANT], fraicheurS: 600,
    charger: async (ctx, o) => {
      const b = bornes(lirePeriode(o.periode, "mois"), ctx.maintenant);
      const q = await ctx.db.quote.findMany({ where: { signedAt: { gte: b.debutPrec, lt: b.fin } }, select: { signedAt: true, sousTotal: true }, take: 1000 });
      const now = q.filter((x) => x.signedAt! >= b.debut);
      const avant = q.length - now.length;
      const total = now.reduce((t, x) => t + Number(x.sousTotal), 0);
      return {
        genre: "chiffre", valeur: String(now.length), libelle: `signée${now.length > 1 ? "s" : ""} ${b.nom}`,
        sous: o.montant !== false && now.length ? `${argent(total)} avant taxes` : undefined,
        tendance: tendance(now.length, avant, b.nomPrec), ton: now.length ? "bon" : "neutre", lien: "/devis",
      };
    },
  },
  {
    id: "ventes.objectif-signatures",
    titre: "Objectif de signatures du mois",
    description: "Soumissions signées ce mois-ci par rapport à ton objectif (réglable).",
    categorie: "ventes", icone: "Target", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen"], options: [{ cle: "cible", libelle: "Objectif (signatures par mois)", type: "nombre", defaut: 4, min: 1, max: 200 }], fraicheurS: 600,
    charger: async (ctx, o) => {
      const b = bornes("mois", ctx.maintenant);
      const n = await ctx.db.quote.count({ where: { signedAt: { gte: b.debut, lt: b.fin } } });
      const cible = nombre(o, "cible", 4, 1, 200);
      return { genre: "progression", valeur: n, cible, libelle: "signatures ce mois-ci", texte: `${n} sur ${cible}`, ton: n >= cible ? "bon" : "neutre", lien: "/devis" };
    },
  },
  {
    id: "ventes.taux-conclusion",
    titre: "Taux de conclusion (90 jours)",
    description: "Soumissions signées sur toutes celles décidées (signées, refusées ou expirées) dans les 90 derniers jours.",
    categorie: "ventes", icone: "Percent", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen"], fraicheurS: 1800,
    charger: async (ctx) => {
      const debut90 = new Date(ctx.maintenant.getTime() - 90 * JOUR);
      const q = await ctx.db.quote.findMany({
        where: { OR: [{ signedAt: { gte: debut90 } }, { status: { in: ["REFUSE", "EXPIRE"] }, updatedAt: { gte: debut90 } }] },
        take: 3000, select: { status: true, signedAt: true, updatedAt: true, dateValidite: true, brouillonAnnuleLe: true },
      });
      const t = tauxConclusion90j(
        q.map((x) => ({ status: String(x.status), signedAt: x.signedAt, brouillonAnnuleLe: x.brouillonAnnuleLe, decideLe: x.status === "EXPIRE" ? (x.dateValidite ?? x.updatedAt) : x.updatedAt })),
        { fin: ctx.maintenant },
      );
      if (t.pct === null) return { genre: "vide", message: "Aucune soumission décidée dans les 90 derniers jours.", lien: "/rendement" };
      return { genre: "chiffre", valeur: `${t.pct} %`, libelle: "taux de conclusion", sous: `${t.signees} signées sur ${t.decidees} décidées`, ton: t.pct >= 30 ? "bon" : "neutre", lien: "/rendement" };
    },
  },
  {
    id: "ventes.delai-visite-soumission",
    titre: "Délai visite → soumission",
    description: "Nombre médian de jours entre la fin de la visite et l'envoi de la soumission (soumissions envoyées dans la période).",
    categorie: "ventes", icone: "Gauge", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen"], fraicheurS: 1800,
    options: [{ cle: "jours", libelle: "Soumissions envoyées depuis (jours)", type: "nombre", defaut: 30, min: 7, max: 365 }],
    charger: async (ctx, o) => {
      const jours = nombre(o, "jours", 30, 7, 365);
      const q = await ctx.db.quote.findMany({
        where: { premierEnvoiLe: { gte: new Date(ctx.maintenant.getTime() - jours * JOUR), lte: ctx.maintenant } }, take: 500,
        select: { premierEnvoiLe: true, lead: { select: { rdvAt: true, appointments: { select: { dateHeure: true, dureeMin: true, statut: true } } } } },
      });
      const delais = q
        .map((x) => (x.lead && x.premierEnvoiLe ? delaiVisiteSoumissionJours(finDeVisite(x.lead.appointments, x.lead.rdvAt, x.premierEnvoiLe), x.premierEnvoiLe) : null))
        .filter((d): d is number => d !== null);
      const med = mediane(delais);
      if (med === null) return { genre: "vide", message: `Aucune soumission après visite dans les ${jours} derniers jours.`, lien: "/rendement" };
      return { genre: "chiffre", valeur: `${Math.round(med * 10) / 10} j`, libelle: "médiane visite → soumission", sous: `sur ${delais.length} soumission${delais.length > 1 ? "s" : ""}`, ton: med <= 3 ? "bon" : med <= 7 ? "attention" : "alerte", lien: "/rendement" };
    },
  },
  widgetEtape({
    id: "ventes.corrections-en-attente", titre: "Corrections de soumission", icone: "FileDiff", stage: "CORRECTION_SOUMISSION",
    description: "Clients qui ont demandé des changements à leur soumission : à corriger et renvoyer.", vide: "Aucune correction en attente.",
  }),
  widgetEtape({
    id: "ventes.appels-sans-reponse", titre: "Appelés, pas répondu", icone: "PhoneMissed", stage: "APPEL_SANS_REPONSE",
    description: "Leads appelés qui n'ont pas répondu : à rappeler.", vide: "Aucun appel à refaire.",
  }),
  widgetEtape({
    id: "ventes.a-relancer", titre: "À relancer", icone: "RotateCcw", stage: "A_RELANCER",
    description: "Leads que l'équipe doit rappeler elle-même (suivis automatiques arrêtés).", vide: "Aucun lead à relancer.",
  }),
  widgetEtape({
    id: "ventes.propositions-3d", titre: "Propositions 3D en attente", icone: "Box", stage: "PROPOSITION_3D",
    description: "Plans 3D et matériaux proposés : on attend les choix du client.", vide: "Aucune proposition 3D en attente.",
  }),
  {
    id: "ventes.configurateurs-sans-choix",
    titre: "Configurateurs envoyés sans choix",
    description: "Configurateurs 3D envoyés au client qui n'a pas encore envoyé ses choix, le plus ancien d'abord.",
    categorie: "ventes", icone: "Boxes", roles: BUREAU, fonction: "fiches",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
    charger: async (ctx, o, taille) => {
      const c = await ctx.db.configurateur.findMany({ where: { statut: "ENVOYE" }, orderBy: { updatedAt: "asc" }, take: 50, select: { id: true, titre: true, updatedAt: true, lead: { select: { title: true, city: true } } } });
      if (taille === "petit") return { genre: "chiffre", valeur: String(c.length), libelle: "configurateurs sans choix", ton: c.length ? "attention" : "bon", lien: "/configurateurs" };
      return liste(
        c.map((x) => ({ titre: sansCoordonnees(x.titre).slice(0, 60), sous: x.lead ? quiEtOu(x.lead.title, x.lead.city) : undefined, valeur: `${joursDepuis(x.updatedAt, ctx.maintenant)} j`, lien: `/configurateurs/${x.id}` })),
        nbLignes(o, taille), "Aucun configurateur en attente.", "/configurateurs",
      );
    },
  },
  {
    id: "ventes.brouillons-a-annuler",
    titre: "Vieux brouillons de soumission",
    description: "Brouillons pas touchés depuis longtemps : à finir ou à annuler (rien n'est annulé d'ici).",
    categorie: "ventes", icone: "FileX", roles: BUREAU, fonction: "soumissions",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, { cle: "jours", libelle: "Sans changement depuis (jours)", type: "nombre", defaut: 30, min: 7, max: 365 }], fraicheurS: 1800,
    charger: async (ctx, o, taille) => {
      const q = await ctx.db.quote.findMany({
        where: { status: "BROUILLON", brouillonAnnuleLe: null, updatedAt: { lt: new Date(ctx.maintenant.getTime() - nombre(o, "jours", 30, 7, 365) * JOUR) } },
        orderBy: { updatedAt: "asc" }, take: 100, select: { id: true, numero: true, updatedAt: true, lead: { select: { title: true } }, client: { select: { name: true } } },
      });
      if (taille === "petit") return { genre: "chiffre", valeur: String(q.length), libelle: "vieux brouillons", ton: q.length ? "attention" : "bon", lien: "/devis" };
      return liste(
        q.map((x) => ({ titre: `${x.numero} · ${prenom(x.lead?.title ?? x.client?.name)}`, valeur: `${joursDepuis(x.updatedAt, ctx.maintenant)} j`, lien: `/devis/${x.id}` })),
        nbLignes(o, taille), "Aucun vieux brouillon.", "/devis",
      );
    },
  },
  {
    id: "ventes.gagnes-perdus",
    titre: "Leads gagnés et perdus",
    description: "Leads passés à « Gagné » ou à « Perdu » cette semaine ou ce mois-ci.",
    categorie: "ventes", icone: "Trophy", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen"], options: [{ ...OPT_PERIODE, defaut: "semaine" } as OptionWidget], fraicheurS: 900,
    charger: async (ctx, o) => {
      const b = bornes(lirePeriode(o.periode), ctx.maintenant);
      const g = await ctx.db.leadEtapeChangement.groupBy({ by: ["a"], where: { a: { in: ["GAGNE", "PERDU"] }, le: { gte: b.debut, lt: b.fin } }, _count: { _all: true } });
      const n = (s: LeadStage) => g.find((x) => x.a === s)?._count._all ?? 0;
      if (!n("GAGNE") && !n("PERDU")) return { genre: "vide", message: `Aucun lead gagné ni perdu ${b.nom}.`, lien: "/leads/entonnoir" };
      return { genre: "repartition", libelle: b.nom, lien: "/leads/entonnoir", parts: [{ etiquette: "Gagnés", valeur: n("GAGNE"), ton: "bon" }, { etiquette: "Perdus", valeur: n("PERDU"), ton: "alerte" }] };
    },
  },
  {
    id: "ventes.leads-par-source",
    titre: "Leads par source",
    description: "D'où viennent les leads entrés cette semaine ou ce mois-ci (site, publicité, référence…).",
    categorie: "ventes", icone: "PieChart", roles: BUREAU, fonction: "crm",
    tailles: ["moyen", "grand"], options: [{ ...OPT_PERIODE, defaut: "mois" } as OptionWidget], fraicheurS: 1800,
    charger: async (ctx, o) => {
      const b = bornes(lirePeriode(o.periode, "mois"), ctx.maintenant);
      const g = await ctx.db.lead.groupBy({ by: ["source"], where: { createdAt: { gte: b.debut, lt: b.fin } }, _count: { _all: true } });
      const parts = g
        .map((x) => ({ etiquette: x.source ? leadSourceLabel[x.source as LeadSource] : "Inconnue", valeur: x._count._all }))
        .filter((p) => p.valeur > 0)
        .sort((a, b2) => b2.valeur - a.valeur);
      if (!parts.length) return { genre: "vide", message: `Aucun lead ${b.nom}.`, lien: "/rendement" };
      return { genre: "repartition", parts, libelle: `${parts.reduce((t, p) => t + p.valeur, 0)} leads ${b.nom}`, lien: "/rendement" };
    },
  },
  {
    id: "ventes.leads-par-jour",
    titre: "Leads reçus par jour",
    description: "Nombre de leads entrés chaque jour, sur les 7 ou 14 derniers jours.",
    categorie: "ventes", icone: "BarChart3", roles: BUREAU, fonction: "crm",
    tailles: ["moyen", "grand"], fraicheurS: 900,
    options: [{ cle: "jours", libelle: "Nombre de jours", type: "choix", defaut: "7", choix: [{ valeur: "7", libelle: "7 jours" }, { valeur: "14", libelle: "14 jours" }] }],
    charger: async (ctx, o) => {
      const jours = nombre(o, "jours", 7, 1, 14);
      const auj = aujourdhuiQuebec(ctx.maintenant);
      const premier = decalerJour(auj, -(jours - 1));
      const l = await ctx.db.lead.findMany({ where: { createdAt: { gte: debutJourQuebec(premier), lt: finJourQuebec(auj) } }, select: { createdAt: true }, take: 3000 });
      const compte = new Map<string, number>();
      for (const x of l) { const j = aujourdhuiQuebec(x.createdAt); compte.set(j, (compte.get(j) ?? 0) + 1); }
      const points = Array.from({ length: jours }, (_, i) => {
        const j = decalerJour(premier, i);
        return { etiquette: `${j.slice(8, 10)}/${j.slice(5, 7)}`, valeur: compte.get(j) ?? 0 };
      });
      return { genre: "serie", points, libelle: "leads par jour", total: `${l.length} en ${jours} jours`, lien: "/leads" };
    },
  },
  {
    id: "ventes.dernier-lead",
    titre: "Dernier lead reçu",
    description: "Le plus récent lead : prénom, ville et type de projet.",
    categorie: "ventes", icone: "Sparkles", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen"], fraicheurS: 60,
    charger: async (ctx) => {
      const l = await ctx.db.lead.findFirst({
        where: { archivedAt: null }, orderBy: { createdAt: "desc" },
        select: { id: true, title: true, city: true, createdAt: true, details: true, categorieTravaux: { select: { libelle: true } } },
      });
      if (!l) return { genre: "vide", message: "Aucun lead pour l'instant.", lien: "/leads" };
      const type = l.categorieTravaux?.libelle ?? lireDetails(l.details)?.typeTravaux ?? null;
      return { genre: "texte", texte: quiEtOu(l.title, l.city), sous: [type ? sansCoordonnees(type) : null, `il y a ${dureeEnMots(l.createdAt, ctx.maintenant)}`].filter(Boolean).join(" · "), lien: `/leads/${l.id}` };
    },
  },
  {
    id: "ventes.mes-leads",
    titre: "Mes leads",
    description: "Leads ouverts qui me sont assignés (ou tous les leads, au choix), les plus récemment actifs d'abord.",
    categorie: "ventes", icone: "UserCheck", roles: BUREAU_ET_CP, fonction: "crm",
    tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES, OPT_PORTEE("miens")], fraicheurS: 300,
    charger: async (ctx, o, taille) => {
      const where: Prisma.LeadWhereInput = { archivedAt: null, stage: { notIn: ETAPES_FERMEES }, ...(lesMiens(ctx, o, "miens") ? { assignedToId: ctx.utilisateur.id } : {}) };
      if (taille === "petit") {
        const n = await ctx.db.lead.count({ where });
        return { genre: "chiffre", valeur: String(n), libelle: "leads ouverts", lien: lien(ctx, "/leads") };
      }
      const max = nbLignes(o, taille);
      const [leads, n] = await Promise.all([
        ctx.db.lead.findMany({ where, orderBy: { updatedAt: "desc" }, take: max, select: { id: true, title: true, city: true, stage: true } }),
        ctx.db.lead.count({ where }),
      ]);
      if (!leads.length) return { genre: "vide", message: "Aucun lead ouvert.", lien: lien(ctx, "/leads") };
      return {
        genre: "liste", lien: lien(ctx, "/leads"), plus: n > leads.length ? n - leads.length : undefined,
        lignes: leads.map((l) => ({ titre: quiEtOu(l.title, l.city), sous: LIBELLE_ETAPE[l.stage] ?? leadStageLabel[l.stage], lien: lien(ctx, `/leads/${l.id}`) })),
      };
    },
  },
  {
    id: "ventes.raccourcis",
    titre: "Raccourcis ventes",
    description: "Boutons pour aller vite : leads, agenda, nouvelle estimation, nouvelle soumission, boîte À répondre.",
    categorie: "ventes", icone: "Zap", roles: BUREAU, fonction: "crm",
    tailles: ["petit", "moyen"], fraicheurS: 86_400,
    charger: async () => ({
      genre: "actions",
      boutons: [
        { libelle: "Leads", lien: "/leads", icone: "Users" },
        { libelle: "Agenda", lien: "/agenda", icone: "CalendarPlus" },
        { libelle: "Nouvelle estimation", lien: "/estimations/nouvelle", icone: "Calculator" },
        { libelle: "Nouvelle soumission", lien: "/devis/nouveau", icone: "FilePlus2" },
        { libelle: "À répondre", lien: "/messages", icone: "MessageSquareReply" },
      ],
    }),
  },
];
