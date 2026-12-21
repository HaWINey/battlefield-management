// Statistiques du site public de l'entreprise : collecte (route /api/site/collect) et rapport (page /site-web).
// Voir le modèle SiteVue (prisma/schema.prisma) pour les règles d'anonymat.
import { createHash, randomBytes } from "node:crypto";
import { getIdentite } from "@/lib/organisation/parametres";
import { reglagesOrg } from "@/lib/reglages";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import {
  appareil,
  canal,
  court,
  domaineReferent,
  estRobot,
  ID_VALIDE,
  jourQuebec,
  nettoyerChemin,
  type Canal,
} from "@/lib/site-stats";

/* ───────────────────────── Collecte ───────────────────────── */

const CLE_SEL = "site-stats:sel";
let selMemoire: { jour: string; sel: string } | null = null;

/** Sel aléatoire du jour. L'ancien est écrasé (donc détruit) au changement de jour. */
async function selDuJour(): Promise<string> {
  const jour = jourQuebec(new Date());
  if (selMemoire?.jour === jour) return selMemoire.sel;
  const ligne = await (await reglagesOrg()).lire(CLE_SEL);
  if (ligne !== null) {
    try {
      const v = JSON.parse(ligne) as { jour: string; sel: string };
      if (v.jour === jour && v.sel) {
        selMemoire = v;
        return v.sel;
      }
    } catch {
      /* valeur illisible : on la remplace */
    }
  }
  const nouveau = { jour, sel: randomBytes(32).toString("hex") };
  await (await reglagesOrg()).ecrire(CLE_SEL, JSON.stringify(nouveau));
  selMemoire = nouveau;
  return nouveau.sel;
}

const DUREE_MAX_MS = 2 * 60 * 60 * 1000;
const RETENTION_JOURS = 400;

export type ResultatCollecte = "ok" | "ignore" | "invalide";

/**
 * Un signal du navigateur :
 * - { t:"vue", id, s, p, w, o:{ref,us,um,uc,gclid,fbclid} } : nouvelle page vue
 * - { t:"fin", id, d, sc } : temps actif cumulé (ms) et défilement max (%) de la page
 * - { t:"evt", id, e:"formulaire"|"appel"|"lead", lead? }
 */
export async function enregistrerSignal(corps: unknown, ip: string | null, ua: string | null): Promise<ResultatCollecte> {
  if (estRobot(ua)) return "ignore";
  if (!corps || typeof corps !== "object") return "invalide";
  const b = corps as Record<string, unknown>;
  const id = typeof b.id === "string" && ID_VALIDE.test(b.id) ? b.id : null;
  if (!id) return "invalide";

  if (b.t === "vue") {
    const session = typeof b.s === "string" && ID_VALIDE.test(b.s) ? b.s : null;
    if (!session) return "invalide";
    const o = (b.o && typeof b.o === "object" ? b.o : {}) as Record<string, unknown>;
    const referent = domaineReferent(o.ref, (await getIdentite()).site);
    const utmSource = court(o.us);
    const utmMedium = court(o.um);
    const utmCampaign = court(o.uc);
    const source: Canal = canal({
      ref: referent,
      us: utmSource,
      um: utmMedium,
      gclid: o.gclid === true,
      fbclid: o.fbclid === true,
    });
    const sel = await selDuJour();
    const visiteur = createHash("sha256").update(`${sel}|${ip ?? ""}|${ua ?? ""}`).digest("hex").slice(0, 32);
    await (await prismaOrg()).db.siteVue.upsert({
      where: { id },
      create: {
        organizationId: await getOrgId(),
        id,
        session,
        visiteur,
        chemin: nettoyerChemin(b.p),
        source,
        referent,
        utmSource,
        utmMedium,
        utmCampaign,
        appareil: appareil(b.w, ua),
      },
      update: {},
    });
    // Purge des vieilles lignes, de temps en temps (≈ 1 page vue sur 200).
    if (Math.random() < 0.005) {
      await (await prismaOrg()).db.siteVue.deleteMany({ where: { creeLe: { lt: new Date(Date.now() - RETENTION_JOURS * 86_400_000) } } });
    }
    return "ok";
  }

  const vue = await (await prismaOrg()).db.siteVue.findUnique({ where: { id }, select: { dureeMs: true, defilement: true } });
  if (!vue) return "ignore";

  if (b.t === "fin") {
    const d = typeof b.d === "number" && Number.isFinite(b.d) ? Math.min(Math.max(0, Math.round(b.d)), DUREE_MAX_MS) : 0;
    const sc = typeof b.sc === "number" && Number.isFinite(b.sc) ? Math.min(Math.max(0, Math.round(b.sc)), 100) : 0;
    if (d <= vue.dureeMs && sc <= vue.defilement) return "ok";
    await (await prismaOrg()).db.siteVue.update({
      where: { id },
      data: { dureeMs: Math.max(d, vue.dureeMs), defilement: Math.max(sc, vue.defilement) },
    });
    return "ok";
  }

  if (b.t === "evt") {
    if (b.e === "formulaire") await (await prismaOrg()).db.siteVue.update({ where: { id }, data: { formulaire: true } });
    else if (b.e === "appel") await (await prismaOrg()).db.siteVue.update({ where: { id }, data: { appel: true } });
    else if (b.e === "lead") {
      const lead = typeof b.lead === "string" && /^[a-z0-9]{10,40}$/i.test(b.lead) ? b.lead : null;
      // Le lead doit exister : on ne relie pas une visite à un identifiant inventé.
      const existe = lead ? await (await prismaOrg()).db.lead.findUnique({ where: { id: lead }, select: { id: true } }) : null;
      await (await prismaOrg()).db.siteVue.update({ where: { id }, data: { formulaire: true, leadId: existe ? lead : "inconnu" } });
    } else return "invalide";
    return "ok";
  }
  return "invalide";
}

/* ───────────────────────── Rapport ───────────────────────── */

type Vue = {
  id: string;
  creeLe: Date;
  session: string;
  visiteur: string;
  chemin: string;
  source: string;
  utmCampaign: string | null;
  appareil: string;
  dureeMs: number;
  defilement: number;
  formulaire: boolean;
  appel: boolean;
  leadId: string | null;
};

export interface SessionResume {
  session: string;
  debut: Date;
  source: string;
  campagne: string | null;
  appareil: string;
  pages: { chemin: string; dureeMs: number }[];
  dureeMs: number;
  formulaire: boolean;
  appel: boolean;
  leadId: string | null;
}

interface Totaux {
  visiteurs: number;
  visites: number;
  pagesVues: number;
  dureeMoyMs: number;
  pagesParVisite: number;
  rapidesPct: number;
  formulaires: number;
  appels: number;
  leads: number;
  conversionPct: number;
}

function regrouperSessions(vues: Vue[]): SessionResume[] {
  const m = new Map<string, SessionResume>();
  for (const v of vues) {
    let s = m.get(v.session);
    if (!s) {
      s = {
        session: v.session,
        debut: v.creeLe,
        source: v.source,
        campagne: v.utmCampaign,
        appareil: v.appareil,
        pages: [],
        dureeMs: 0,
        formulaire: false,
        appel: false,
        leadId: null,
      };
      m.set(v.session, s);
    }
    if (v.creeLe < s.debut) {
      s.debut = v.creeLe;
      s.source = v.source;
      s.campagne = v.utmCampaign;
    }
    s.pages.push({ chemin: v.chemin, dureeMs: v.dureeMs });
    s.dureeMs += v.dureeMs;
    s.formulaire ||= v.formulaire;
    s.appel ||= v.appel;
    if (v.leadId && v.leadId !== "inconnu") s.leadId = v.leadId;
    else if (v.leadId && !s.leadId) s.leadId = "inconnu";
  }
  return [...m.values()].sort((a, b) => b.debut.getTime() - a.debut.getTime());
}

function totaux(vues: Vue[], sessions: SessionResume[]): Totaux {
  const visiteurs = new Set(vues.map((v) => `${jourQuebec(v.creeLe)}|${v.visiteur}`)).size;
  const n = sessions.length;
  const leads = sessions.filter((s) => s.leadId).length;
  const pct = (x: number) => (n ? Math.round((x / n) * 1000) / 10 : 0);
  return {
    visiteurs,
    visites: n,
    pagesVues: vues.length,
    dureeMoyMs: n ? Math.round(sessions.reduce((a, s) => a + s.dureeMs, 0) / n) : 0,
    pagesParVisite: n ? Math.round((vues.length / n) * 10) / 10 : 0,
    rapidesPct: pct(sessions.filter((s) => s.pages.length === 1 && s.dureeMs < 10_000).length),
    formulaires: sessions.filter((s) => s.formulaire).length,
    appels: sessions.filter((s) => s.appel).length,
    leads,
    conversionPct: pct(leads),
  };
}

const SELECT = {
  id: true,
  creeLe: true,
  session: true,
  visiteur: true,
  chemin: true,
  source: true,
  utmCampaign: true,
  appareil: true,
  dureeMs: true,
  defilement: true,
  formulaire: true,
  appel: true,
  leadId: true,
} as const;

export async function rapportSite(jours: number) {
  const maintenant = new Date();
  const debut = new Date(maintenant.getTime() - jours * 86_400_000);
  const debutPrec = new Date(debut.getTime() - jours * 86_400_000);

  const [vues, vuesPrec] = await Promise.all([
    (await prismaOrg()).db.siteVue.findMany({ where: { creeLe: { gte: debut } }, select: SELECT, orderBy: { creeLe: "asc" } }),
    (await prismaOrg()).db.siteVue.findMany({ where: { creeLe: { gte: debutPrec, lt: debut } }, select: SELECT }),
  ]);
  const sessions = regrouperSessions(vues);
  const t = totaux(vues, sessions);
  const tPrec = totaux(vuesPrec, regrouperSessions(vuesPrec));

  // Par jour (heure de Québec), jours vides inclus
  const parJour = new Map<string, { visites: Set<string>; leads: number; pagesVues: number }>();
  for (let i = jours - 1; i >= 0; i--) {
    parJour.set(jourQuebec(new Date(maintenant.getTime() - i * 86_400_000)), { visites: new Set(), leads: 0, pagesVues: 0 });
  }
  for (const v of vues) {
    const j = parJour.get(jourQuebec(v.creeLe));
    if (!j) continue;
    j.visites.add(v.session);
    j.pagesVues++;
  }
  for (const s of sessions) if (s.leadId) {
    const j = parJour.get(jourQuebec(s.debut));
    if (j) j.leads++;
  }

  // Pages
  const pages = new Map<string, { vues: number; dureeMs: number; defil: number; entrees: number; formulaires: number; leads: number }>();
  for (const v of vues) {
    const p = pages.get(v.chemin) ?? { vues: 0, dureeMs: 0, defil: 0, entrees: 0, formulaires: 0, leads: 0 };
    p.vues++;
    p.dureeMs += v.dureeMs;
    p.defil += v.defilement;
    if (v.formulaire) p.formulaires++;
    if (v.leadId) p.leads++;
    pages.set(v.chemin, p);
  }
  for (const s of sessions) {
    const p = pages.get(s.pages[0]?.chemin);
    if (p) p.entrees++;
  }

  // Sources, appareils, campagnes (par visite)
  const grouper = (cle: (s: SessionResume) => string | null) => {
    const m = new Map<string, { visites: number; dureeMs: number; leads: number }>();
    for (const s of sessions) {
      const k = cle(s);
      if (!k) continue;
      const g = m.get(k) ?? { visites: 0, dureeMs: 0, leads: 0 };
      g.visites++;
      g.dureeMs += s.dureeMs;
      if (s.leadId) g.leads++;
      m.set(k, g);
    }
    return [...m.entries()]
      .map(([nom, g]) => ({
        nom,
        visites: g.visites,
        dureeMoyMs: Math.round(g.dureeMs / g.visites),
        leads: g.leads,
        conversionPct: Math.round((g.leads / g.visites) * 1000) / 10,
      }))
      .sort((a, b) => b.visites - a.visites);
  };

  // Leads venus du site, avec leur titre
  const sessionsLead = sessions.filter((s) => s.leadId).slice(0, 25);
  const ids = sessionsLead.map((s) => s.leadId).filter((x): x is string => !!x && x !== "inconnu");
  const leads = ids.length
    ? await (await prismaOrg()).db.lead.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, stage: true } })
    : [];
  const leadParId = new Map(leads.map((l) => [l.id, l]));

  return {
    jours,
    totaux: t,
    precedent: tPrec,
    parJour: [...parJour.entries()].map(([jour, j]) => ({ jour, visites: j.visites.size, pagesVues: j.pagesVues, leads: j.leads })),
    pages: [...pages.entries()]
      .map(([chemin, p]) => ({
        chemin,
        vues: p.vues,
        entrees: p.entrees,
        dureeMoyMs: Math.round(p.dureeMs / p.vues),
        defilementMoy: Math.round(p.defil / p.vues),
        formulaires: p.formulaires,
        leads: p.leads,
      }))
      .sort((a, b) => b.vues - a.vues),
    sources: grouper((s) => s.source),
    appareils: grouper((s) => s.appareil),
    campagnes: grouper((s) => s.campagne),
    leadsDuSite: sessionsLead.map((s) => ({ ...s, lead: s.leadId ? leadParId.get(s.leadId) ?? null : null })),
    recentes: sessions.slice(0, 40),
    premiereVue: (await (await prismaOrg()).db.siteVue.findFirst({ orderBy: { creeLe: "asc" }, select: { creeLe: true } }))?.creeLe ?? null,
  };
}

export type RapportSite = Awaited<ReturnType<typeof rapportSite>>;
