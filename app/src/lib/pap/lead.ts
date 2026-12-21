/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §7 règles 1 et 4, T2.5) — fiche lead rapide créée à la porte.
 *
 * Doublons : on cherche un lead ou un client existant par TÉLÉPHONE (10 derniers chiffres), puis COURRIEL, puis ADRESSE
 * normalisée.
 *   - Lead ACTIF trouvé → pas de nouveau lead : la porte y est rattachée et le responsable est averti (tâche).
 *   - Client trouvé    → nouveau lead rattaché au client.
 * Le lead : source PORTE_A_PORTE, vendeurPapId (base de la commission), catégorie de travaux (Terrassement par défaut),
 * consentement Loi 25 (consentAt / consentSource), qualification terrassement dans `details.porteAPorte`.
 * Il N'ENTRE PAS dans les séquences automatiques du Lead Engine (lib/actions/lead-followup.ts l'exclut par sa source ;
 * engagementStatus HANDOFF = aucune réponse automatique de l'IA, sms-entrant crée une tâche) : il reçoit seulement la
 * confirmation et le rappel du RDV (lib/pap/rdv.ts), puis le parcours normal de la soumission.
 */
import type { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { enregistrerTouche } from "@/lib/marketing/touches";
import { CODE_STATUT } from "./statuts";
import { poserStatutAutomatique } from "./cognage";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";

// ─── Normalisation (pure) ─────────────────────────────────────────────────────

/** 10 derniers chiffres d'un numéro nord-américain ; null si moins de 10 chiffres. */
export function normaliserTelephone(t: string | null | undefined): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

export function normaliserCourriel(c: string | null | undefined): string | null {
  const v = (c ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

const ABREVIATIONS: [RegExp, string][] = [
  [/\bboulevard\b|\bboul\b|\bbd\b/g, "boul"],
  [/\bavenue\b|\bave\b|\bav\b/g, "av"],
  [/\bchemin\b|\bch\b/g, "ch"],
  [/\bmontee\b|\bmtee\b/g, "montee"],
  [/\bsainte\b|\bste\b/g, "ste"],
  [/\bsaint\b|\bst\b/g, "st"],
  [/\brue\b|\brang\b|\bdu\b|\bde\b|\bdes\b|\bla\b|\ble\b|\bles\b|\bl\b|\bd\b/g, ""],
];

/**
 * Adresse normalisée pour comparer : minuscules sans accents ni ponctuation, abréviations unifiées, mots vides retirés,
 * ville et code postal retirés (on garde « numéro + rue »). « 1234, rue Saint-Jean, Québec » → « 1234 st jean ».
 */
export function normaliserAdresse(a: string | null | undefined): string | null {
  if (!a) return null;
  let s = a.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // « 1234 rue X, Québec, G1A 1A1 » → partie avant la 1re virgule (« 1234, rue X, … » : le numéro et la rue).
  const parties = s.split(",");
  s = /^\s*\d+[a-z]?\s*$/.test(parties[0] ?? "") && parties[1] ? `${parties[0]} ${parties[1]}` : (parties[0] ?? s);
  s = s.replace(/\b[a-z]\d[a-z]\s?\d[a-z]\d\b/g, " "); // code postal
  s = s.replace(/[^a-z0-9]+/g, " ");
  for (const [re, r] of ABREVIATIONS) s = s.replace(re, r);
  s = s.replace(/\s+/g, " ").trim();
  return /^\d/.test(s) && s.length >= 4 ? s : null;
}

export type Correspondance = "telephone" | "courriel" | "adresse";

export interface CandidatDoublon {
  type: "LEAD" | "CLIENT";
  id: string;
  par: Correspondance;
  /** Lead : actif = ni archivé ni terminé (PERDU, FINI). Client : toujours. */
  actif: boolean;
  /** Lead : client lié (pour rattacher le nouveau lead). */
  clientId?: string | null;
  responsableId?: string | null;
  titre: string;
}

const RANG: Record<Correspondance, number> = { telephone: 0, courriel: 1, adresse: 2 };

/**
 * Décision (pure) : lead actif (le plus fort) → rattacher ; sinon client → nouveau lead lié au client ; sinon nouveau.
 * Entre deux candidats du même genre : téléphone avant courriel avant adresse.
 */
export function deciderDoublon(c: CandidatDoublon[]): { action: "RATTACHER"; lead: CandidatDoublon } | { action: "NOUVEAU"; clientId: string | null; client?: CandidatDoublon } {
  const tri = [...c].sort((a, b) => RANG[a.par] - RANG[b.par]);
  const lead = tri.find((x) => x.type === "LEAD" && x.actif);
  if (lead) return { action: "RATTACHER", lead };
  const client = tri.find((x) => x.type === "CLIENT") ?? tri.find((x) => x.type === "LEAD" && x.clientId);
  if (client) return { action: "NOUVEAU", clientId: client.type === "CLIENT" ? client.id : client.clientId!, client };
  return { action: "NOUVEAU", clientId: null };
}

const ETAPES_TERMINEES = ["PERDU", "FINI"];

// ─── Recherche en base ────────────────────────────────────────────────────────

export async function chercherDoublons(orgId: string, q: { telephone?: string | null; courriel?: string | null; adresse?: string | null }): Promise<CandidatDoublon[]> {
  const db = prismaPourOrg(prisma, orgId);
  const out: CandidatDoublon[] = [];
  const tel = normaliserTelephone(q.telephone);
  const mail = normaliserCourriel(q.courriel);
  const adr = normaliserAdresse(q.adresse);
  const lead = (l: { id: string; title: string; stage: string; archivedAt: Date | null; clientId: string | null; assignedToId: string | null }, par: Correspondance): CandidatDoublon => ({
    type: "LEAD", id: l.id, par, titre: l.title, clientId: l.clientId, responsableId: l.assignedToId, actif: !l.archivedAt && !ETAPES_TERMINEES.includes(l.stage),
  });
  const champsLead = { id: true, title: true, stage: true, archivedAt: true, clientId: true, assignedToId: true } as const;

  if (tel) {
    const ids = await sqlOrg(orgId).$queryRaw<{ id: string; type: string }[]>`
      SELECT l.id, 'LEAD' AS type FROM "Lead" l WHERE l."organizationId" = ${orgId} AND right(regexp_replace(coalesce(l.phone, ''), '\\D', '', 'g'), 10) = ${tel}
      UNION SELECT c."leadId", 'LEAD' FROM "Contact" c WHERE c."organizationId" = ${orgId} AND c."leadId" IS NOT NULL AND right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ${tel}
      UNION SELECT k.id, 'CLIENT' FROM "Client" k WHERE k."organizationId" = ${orgId} AND right(regexp_replace(coalesce(k.phone, ''), '\\D', '', 'g'), 10) = ${tel}
      UNION SELECT c."clientId", 'CLIENT' FROM "Contact" c WHERE c."organizationId" = ${orgId} AND c."clientId" IS NOT NULL AND right(regexp_replace(coalesce(c.telephone, ''), '\\D', '', 'g'), 10) = ${tel}
      LIMIT 50`;
    const leads = await db.lead.findMany({ where: { id: { in: ids.filter((i) => i.type === "LEAD").map((i) => i.id) } }, select: champsLead });
    out.push(...leads.map((l) => lead(l, "telephone")));
    const clients = await db.client.findMany({ where: { id: { in: ids.filter((i) => i.type === "CLIENT").map((i) => i.id) } }, select: { id: true, name: true, assignedToId: true } });
    out.push(...clients.map((c) => ({ type: "CLIENT" as const, id: c.id, par: "telephone" as const, titre: c.name, actif: true, responsableId: c.assignedToId })));
  }
  if (mail) {
    const contacts = await db.contact.findMany({ where: { email: { equals: mail, mode: "insensitive" } }, select: { leadId: true, clientId: true }, take: 50 });
    const leads = await db.lead.findMany({ where: { id: { in: contacts.map((c) => c.leadId).filter((x): x is string => !!x) } }, select: champsLead });
    out.push(...leads.map((l) => lead(l, "courriel")));
    const clients = await db.client.findMany({
      where: { OR: [{ email: { equals: mail, mode: "insensitive" } }, { id: { in: contacts.map((c) => c.clientId).filter((x): x is string => !!x) } }] },
      select: { id: true, name: true, assignedToId: true },
      take: 20,
    });
    out.push(...clients.map((c) => ({ type: "CLIENT" as const, id: c.id, par: "courriel" as const, titre: c.name, actif: true, responsableId: c.assignedToId })));
  }
  if (adr) {
    const numero = adr.split(" ")[0];
    const [leads, clients] = await Promise.all([
      db.lead.findMany({ where: { address: { startsWith: numero } }, select: { ...champsLead, address: true }, take: 200 }),
      db.client.findMany({ where: { address: { startsWith: numero } }, select: { id: true, name: true, assignedToId: true, address: true }, take: 200 }),
    ]);
    out.push(...leads.filter((l) => normaliserAdresse(l.address) === adr).map((l) => lead(l, "adresse")));
    out.push(...clients.filter((c) => normaliserAdresse(c.address) === adr).map((c) => ({ type: "CLIENT" as const, id: c.id, par: "adresse" as const, titre: c.name, actif: true, responsableId: c.assignedToId })));
  }
  // Un même lead/client trouvé par plusieurs voies : garder la plus forte.
  const vus = new Map<string, CandidatDoublon>();
  for (const c of out.sort((a, b) => RANG[a.par] - RANG[b.par])) if (!vus.has(`${c.type}:${c.id}`)) vus.set(`${c.type}:${c.id}`, c);
  return [...vus.values()];
}

// ─── Création ─────────────────────────────────────────────────────────────────

/** Fiche lead rapide (T2.5), envoyée par le téléphone. */
export interface EntreeLeadPorte {
  porteId: string;
  prenom?: string | null;
  nom: string;
  telephone?: string | null;
  courriel?: string | null;
  /** Code de CategorieTravaux (TERRASSEMENT par défaut). */
  categorieCode?: string | null;
  /** Questions de qualification terrassement. */
  qualification?: {
    proprietaire?: boolean | null;
    projet?: string | null;
    echeance?: string | null;
    /** Fourchette, ex. « 5 000 à 10 000 $ » — jamais montrée au client par texto. */
    budget?: string | null;
    photoDocumentIds?: string[] | null;
  } | null;
  note?: string | null;
  /** Heure (ISO) où l'avis de la Loi 25 a été lu au client et accepté. OBLIGATOIRE. */
  consentementLe: string;
}

export type ResultatLeadPorte =
  | { ok: true; leadId: string; nouveau: boolean; clientId: string | null; doublon: { type: "LEAD" | "CLIENT"; id: string; par: Correspondance; titre: string } | null; avertissement?: string }
  | { ok: false; error: string };

export const SOURCE_CONSENTEMENT = "PORTE_A_PORTE:avis-loi25";

/** Catégorie de travaux par code (lib/leads/categorie.ts du chantier C semera les catégories ; ici on lit seulement). */
async function categorieId(orgId: string, code: string | null | undefined): Promise<string | null> {
  const c = await prismaPourOrg(prisma, orgId).categorieTravaux.findFirst({ where: { code: (code || "TERRASSEMENT").toUpperCase(), actif: true }, select: { id: true } });
  return c?.id ?? null;
}

/** Validation (pure) de la fiche reçue : message d'erreur ou null. */
export function validerLeadPorte(e: Partial<EntreeLeadPorte>, maintenant = new Date()): string | null {
  if (!e.porteId) return "Porte manquante.";
  if (!e.nom?.trim()) return "Nom requis.";
  if (!normaliserTelephone(e.telephone) && !normaliserCourriel(e.courriel)) return "Un téléphone (10 chiffres) ou un courriel valide est requis.";
  const c = new Date(e.consentementLe ?? "");
  if (!Number.isFinite(c.getTime())) return "Consentement (avis de la Loi 25) obligatoire.";
  if (c.getTime() > maintenant.getTime() + 5 * 60_000 || maintenant.getTime() - c.getTime() > 14 * 86_400_000) return "Heure du consentement invalide.";
  return null;
}

/**
 * Contrat D → E : crée (ou rattache) le lead né d'une porte. Le vendeur est l'utilisateur de la session.
 * La porte doit être à l'organisation ; elle reçoit le lead (Porte.leadId).
 */
export async function creerLeadPorte(orgId: string, vendeur: { id: string; name?: string | null }, e: EntreeLeadPorte, maintenant = new Date()): Promise<ResultatLeadPorte> {
  const invalide = validerLeadPorte(e, maintenant);
  if (invalide) return { ok: false, error: invalide };
  const db = prismaPourOrg(prisma, orgId);
  const porte = await db.porte.findFirst({ where: { id: e.porteId, organizationId: orgId } });
  if (!porte) return { ok: false, error: "Porte introuvable." };
  const ref = porte.adresseRefId ? await prisma.adresseRef.findUnique({ where: { id: porte.adresseRefId } }) : null;
  const adresse = ref ? `${ref.numero}${ref.unite ? `-${ref.unite}` : ""} ${ref.rue}` : (porte.adresseManuelle ?? null);
  const ville = ref?.ville ?? porte.ville ?? null;

  const telephone = normaliserTelephone(e.telephone);
  const courriel = normaliserCourriel(e.courriel);
  const decision = deciderDoublon(await chercherDoublons(orgId, { telephone, courriel, adresse }));
  const titre = [e.prenom?.trim(), e.nom.trim()].filter(Boolean).join(" ").slice(0, 120);

  if (decision.action === "RATTACHER") {
    const l = decision.lead;
    await db.porte.updateMany({ where: { id: porte.id }, data: { leadId: l.id } });
    await creerTacheSuiviLead({
        organizationId: orgId,
        titre: `🚪 Porte-à-porte : ${titre} cogné(e) par ${vendeur.name ?? "un vendeur"} — lead déjà actif`,
        description: `Un vendeur porte-à-porte a parlé à ce client (${adresse ?? "adresse inconnue"}). Aucun nouveau lead : le cognage est rattaché à ce lead.${e.note ? `\nNote : ${e.note.slice(0, 300)}` : ""}`,
        priorite: "HAUTE",
        statut: "A_FAIRE",
        leadId: l.id,
        ...(l.responsableId ? { assignedToId: l.responsableId } : {}),
    });
    return { ok: true, leadId: l.id, nouveau: false, clientId: l.clientId ?? null, doublon: { type: "LEAD", id: l.id, par: l.par, titre: l.titre }, avertissement: "Ce client a déjà un dossier actif : le responsable est averti, aucun nouveau lead." };
  }

  const q = e.qualification ?? {};
  const details = {
    porteAPorte: {
      porteId: porte.id,
      vendeurId: vendeur.id,
      proprietaire: q.proprietaire ?? null,
      projet: q.projet?.slice(0, 500) ?? null,
      echeance: q.echeance?.slice(0, 120) ?? null,
      budget: q.budget?.slice(0, 120) ?? null,
      photos: (q.photoDocumentIds ?? []).slice(0, 10),
    },
    typeTravaux: q.projet?.slice(0, 200) ?? null,
  } satisfies Prisma.InputJsonValue;

  const lead = await db.lead.create({
    data: {
      organizationId: orgId,
      title: titre,
      source: "PORTE_A_PORTE",
      stage: "NOUVEAU",
      // Aucune réponse automatique de l'IA ni séquence (règle 4) : le bureau suit, la soumission reprend le parcours normal.
      engagementStatus: "HANDOFF",
      description: e.note?.slice(0, 2000) ?? null,
      address: adresse,
      city: ville,
      postalCode: ref?.codePostal ?? null,
      lat: porte.lat,
      lng: porte.lng,
      phone: telephone ? `+1${telephone}` : null,
      consentAt: new Date(e.consentementLe),
      consentSource: SOURCE_CONSENTEMENT,
      vendeurPapId: vendeur.id,
      categorieTravauxId: await categorieId(orgId, e.categorieCode),
      clientId: decision.clientId,
      details,
      contacts: {
        create: [{ organizationId: orgId, nom: titre, telephone: telephone ? `+1${telephone}` : null, email: courriel, isPrimary: true, ordre: 0 }],
      },
    },
    select: { id: true },
  });
  await db.porte.updateMany({ where: { id: porte.id }, data: { leadId: lead.id } });
  // Touche d'arrivée (L2A-37) : porte-à-porte, au mieux.
  await enregistrerTouche({ leadId: lead.id, source: "PORTE_A_PORTE", canal: "cognage" }, orgId);
  if (decision.clientId) {
    await poserStatutAutomatique(orgId, lead.id, CODE_STATUT.client).catch((err) => journal.warn("[pap] statut Déjà client", err));
  }
  return {
    ok: true,
    leadId: lead.id,
    nouveau: true,
    clientId: decision.clientId,
    doublon: decision.client ? { type: decision.client.type, id: decision.client.id, par: decision.client.par, titre: decision.client.titre } : null,
    ...(decision.clientId ? { avertissement: "Client déjà connu : le lead est rattaché à sa fiche." } : {}),
  };
}

/**
 * « Ne plus me contacter » (règle 4) : appelé par l'opt-out du Lead Engine (lib/orchestrator.ts) → les portes du lead
 * passent à « Ne pas cogner » (sans fin, adresse seulement). Au mieux.
 */
export async function nePlusCognerPourLead(orgId: string, leadId: string): Promise<number> {
  const db = prismaPourOrg(prisma, orgId);
  const statut = await db.statutPorte.findFirst({ where: { code: CODE_STATUT.nePasCogner }, select: { id: true } });
  if (!statut) return 0;
  const r = await db.porte.updateMany({ where: { leadId }, data: { statutId: statut.id, bloqueeSansFin: true, bloqueeJusqua: null, prochaineVisite: null } });
  return r.count;
}
