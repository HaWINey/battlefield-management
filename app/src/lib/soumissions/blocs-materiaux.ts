/**
 * Plan 25 : bibliothèque de blocs « Matériaux » du PDF détaillé (table BlocMateriaux, une par organisation), réutilisables
 * d'un client à l'autre. Un bloc est inséré dans le PDF après l'option qui le nomme (`materiauxId` du contenu).
 * Module SANS "use server" : appelé par les actions blocs_materiaux.* (rôle vérifié par action()).
 */
import { recordAudit, type AuditUser } from "@/lib/audit";
import { prismaOrg } from "@/lib/organisation/db";

export interface LigneMateriau {
  nom: string;
  sousTitre?: string | null;
  avantages: string;
  desavantages: string;
  /** « Inclus », « $ », « $$ », « $$$ », « $$$$ » ou « Ajout » */
  prix: string;
  /** Choix de base (ligne surlignée en rose pâle). */
  inclus: boolean;
}

export interface TableauMateriaux {
  entete: string;
  lignes: LigneMateriau[];
}

export interface BlocMateriauxSaisi {
  titre: string;
  intro?: string | null;
  tableaux: TableauMateriaux[];
  conseils?: string[];
}

export const PRIX_MATERIAU = ["Inclus", "$", "$$", "$$$", "$$$$", "Ajout"] as const;

type Ok<T> = { ok: true; valeur: T } | { ok: false; erreur: string };
const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validation PURE d'un bloc complet (création) ou partiel (`partiel` : modification, champs présents seulement). */
export function validerBloc(v: unknown, partiel = false): Ok<Partial<BlocMateriauxSaisi>> {
  if (!estObjet(v)) return { ok: false, erreur: "Bloc : { titre, intro?, tableaux: [{ entete, lignes: [{ nom, sousTitre?, avantages, desavantages, prix, inclus }] }], conseils? } attendu." };
  const r: Partial<BlocMateriauxSaisi> = {};
  if (!partiel || "titre" in v) {
    const t = txt(v.titre, 120);
    if (!t) return { ok: false, erreur: "titre : obligatoire (120 caractères au plus)." };
    r.titre = t;
  }
  if ("intro" in v) r.intro = v.intro == null ? null : txt(v.intro, 800) || null;
  if (!partiel || "tableaux" in v) {
    if (!Array.isArray(v.tableaux) || !v.tableaux.length || v.tableaux.length > 6) return { ok: false, erreur: "tableaux : 1 à 6 tableaux [{ entete, lignes }]." };
    const tableaux: TableauMateriaux[] = [];
    for (const [i, t] of v.tableaux.entries()) {
      if (!estObjet(t) || !txt(t.entete, 60) || !Array.isArray(t.lignes) || !t.lignes.length || t.lignes.length > 10) return { ok: false, erreur: `tableaux[${i}] : { entete, lignes (1 à 10) } attendu.` };
      const lignes: LigneMateriau[] = [];
      for (const [j, l] of t.lignes.entries()) {
        const nom = estObjet(l) ? txt(l.nom, 60) : "";
        if (!estObjet(l) || !nom) return { ok: false, erreur: `tableaux[${i}].lignes[${j}] : nom obligatoire.` };
        if (!PRIX_MATERIAU.includes(l.prix as never)) return { ok: false, erreur: `tableaux[${i}].lignes[${j}].prix : ${PRIX_MATERIAU.join(", ")}.` };
        lignes.push({ nom, ...(txt(l.sousTitre, 120) ? { sousTitre: txt(l.sousTitre, 120) } : {}), avantages: txt(l.avantages, 400), desavantages: txt(l.desavantages, 400), prix: l.prix as string, inclus: l.inclus === true || l.prix === "Inclus" });
      }
      tableaux.push({ entete: txt(t.entete, 60), lignes });
    }
    r.tableaux = tableaux;
  }
  if ("conseils" in v) {
    if (v.conseils != null && (!Array.isArray(v.conseils) || v.conseils.length > 8 || v.conseils.some((c) => typeof c !== "string"))) return { ok: false, erreur: "conseils : 8 textes au plus." };
    r.conseils = ((v.conseils as string[] | null) ?? []).map((c) => c.trim().slice(0, 400)).filter(Boolean);
  }
  return { ok: true, valeur: r };
}

const CHAMPS = { id: true, titre: true, intro: true, tableaux: true, conseils: true, updatedAt: true } as const;

export async function listerBlocs(recherche?: string | null) {
  const { db } = await prismaOrg();
  const q = recherche?.trim();
  return db.blocMateriaux.findMany({ where: q ? { titre: { contains: q, mode: "insensitive" } } : {}, orderBy: { titre: "asc" }, select: CHAMPS });
}

export async function creerBloc(user: AuditUser, saisie: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = validerBloc(saisie);
  if (!v.ok) return { ok: false, error: v.erreur };
  const { db, orgId } = await prismaOrg();
  if (await db.blocMateriaux.findFirst({ where: { titre: v.valeur.titre! }, select: { id: true } })) return { ok: false, error: `Un bloc « ${v.valeur.titre} » existe déjà : modifiez-le (blocsMateriaux.modifier).` };
  const b = await db.blocMateriaux.create({ data: { organizationId: orgId, titre: v.valeur.titre!, intro: v.valeur.intro ?? null, tableaux: v.valeur.tableaux as never, conseils: v.valeur.conseils ?? [] }, select: { id: true } });
  await recordAudit({ entityType: "QUOTE", entityId: b.id, action: "CREATE", user, summary: `Bloc Matériaux « ${v.valeur.titre} » créé` });
  return { ok: true, id: b.id };
}

export async function modifierBloc(user: AuditUser, id: string, saisie: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = validerBloc(saisie, true);
  if (!v.ok) return { ok: false, error: v.erreur };
  const { db } = await prismaOrg();
  const b = await db.blocMateriaux.findFirst({ where: { id }, select: { id: true, titre: true } });
  if (!b) return { ok: false, error: "Bloc introuvable (blocs_materiaux.lister)." };
  if (v.valeur.titre && v.valeur.titre !== b.titre && (await db.blocMateriaux.findFirst({ where: { titre: v.valeur.titre }, select: { id: true } }))) return { ok: false, error: `Un autre bloc s'appelle déjà « ${v.valeur.titre} ».` };
  await db.blocMateriaux.update({ where: { id }, data: { ...(v.valeur.titre ? { titre: v.valeur.titre } : {}), ...("intro" in v.valeur ? { intro: v.valeur.intro ?? null } : {}), ...(v.valeur.tableaux ? { tableaux: v.valeur.tableaux as never } : {}), ...(v.valeur.conseils ? { conseils: v.valeur.conseils } : {}) } });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Bloc Matériaux « ${v.valeur.titre ?? b.titre} » modifié` });
  return { ok: true, id };
}
