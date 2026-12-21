/**
 * Plan 24 phase 3 : poser les rôles des options d'une soumission (BASE / CHOIX / AJOUT, groupe, requiert, parDefaut).
 * Module SANS "use server" : appelé par l'action serveur `devis.optionsConfigurer` (rôle vérifié par action()).
 *
 * - Refusé si la soumission est signée, annulée, refusée ou expirée.
 * - Écrit les rôles sur les lignes ET dans le brouillon (aiDraft.draft.options, par numéro) : la regénération les garde.
 * - Total stocké = configuration recommandée. Les prix ne changent jamais ici.
 * - PDF refait (même numéro, même lien) seulement s'il peut l'être (brouillon jamais ouvert par le client) ; sinon la
 *   page de signature et le contrat suivent les nouveaux rôles tout de suite, le PDF reste tel quel.
 * - Contrat déjà validé : les rôles et le total entrent dans son empreinte → il redevient « à revalider ».
 */
import { recordAudit, type AuditUser } from "@/lib/audit";
import { prismaOrg } from "@/lib/organisation/db";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { calculerMontants, reglesOptions, validerSelection, type LigneOption } from "./montants";
import { contexteOptions } from "./selection-publique";
import { lignesDevis } from "@/lib/soumission-choix";
import { numeroOption, recalculerTotauxDevis } from "./totaux-devis";

export interface RoleLigneSaisi {
  /** Ligne (get_quote → lignes[].id). */
  id: string;
  role: "BASE" | "CHOIX" | "AJOUT";
  /** Groupe des options exclusives (CHOIX) ; défaut « choix ». */
  groupe?: string | null;
  /** Numéros d'options dont au moins une doit être retenue (AJOUT). */
  requiert?: number[] | null;
  /** Pré-cochée sur la page de signature (une seule par groupe). */
  parDefaut?: boolean | null;
}

type Resultat =
  | { ok: true; montants: { min: number; recommande: number; max: number }; pdfRefait: boolean; note: string }
  | { ok: false; error: string };

const ROLES = new Set(["BASE", "CHOIX", "AJOUT"]);

export async function configurerOptions(user: AuditUser, quoteId: string, saisie: RoleLigneSaisi[]): Promise<Resultat> {
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({
    where: { id: quoteId },
    select: {
      numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, aiDraft: true, typeSoumission: true, estimationDetails: true,
      _count: { select: { vues: true } },
      lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true } },
    },
  });
  if (!q) return { ok: false, error: "Soumission introuvable." };
  if (q.signedAt) return { ok: false, error: "Soumission déjà signée : les options retenues sont figées." };
  if (q.brouillonAnnuleLe) return { ok: false, error: "Ce brouillon a été annulé." };
  if (q.status !== "BROUILLON" && q.status !== "ENVOYE") return { ok: false, error: `Soumission ${q.status.toLowerCase()} : plus de choix d'options possible.` };
  if (!Array.isArray(saisie) || !saisie.length) return { ok: false, error: "Indiquez au moins une ligne avec son rôle." };

  const parId = new Map(q.lignes.map((l) => [l.id, l]));
  const numeros = new Set(q.lignes.map((l) => numeroOption(l.description)).filter((n): n is number => n != null));
  for (const s of saisie) {
    const l = parId.get(s.id);
    if (!l) return { ok: false, error: `Ligne ${s.id} absente de ${q.numero} (get_quote → lignes[].id).` };
    if (!ROLES.has(s.role)) return { ok: false, error: `Rôle « ${s.role} » inconnu : BASE, CHOIX ou AJOUT.` };
    if (numeroOption(l.description) == null) return { ok: false, error: `« ${l.description} » n'est pas une option (« Option N — … ») : un devis simple est signé en entier.` };
    if (Number(l.montant) < 0) return { ok: false, error: `« ${l.description} » a un montant négatif : un rabais ne peut pas être une option.` };
    for (const n of s.requiert ?? []) if (!numeros.has(n)) return { ok: false, error: `L'option ${n} (requise par « ${l.description} ») n'existe pas.` };
  }

  // Nouvelles lignes : saisie appliquée sur les rôles en vigueur (posés ou déduits) des lignes non mentionnées.
  const enVigueur = new Map(contexteOptions(q.lignes, q.aiDraft).regles.options.map((o) => [o.id, o]));
  const nouvelles: LigneOption[] = q.lignes.map((l) => {
    const s = saisie.find((x) => x.id === l.id);
    const v = enVigueur.get(l.id);
    const role = s?.role ?? v?.role ?? "AJOUT";
    return {
      id: l.id, description: l.description, montant: Number(l.montant), role,
      groupe: role === "CHOIX" ? ((s ? s.groupe : v?.groupe)?.trim() || "choix") : null,
      requiert: role === "AJOUT" ? ((s ? s.requiert : v?.requiert) ?? []).filter((n) => n !== numeroOption(l.description)) : [],
      parDefaut: !!(s ? s.parDefaut : v?.parDefaut),
    };
  });
  const groupes = new Map<string, number>();
  for (const l of nouvelles) if (l.role === "CHOIX" && l.parDefaut) groupes.set(l.groupe!, (groupes.get(l.groupe!) ?? 0) + 1);
  for (const [g, n] of groupes) if (n > 1) return { ok: false, error: `Groupe « ${g} » : une seule option peut être pré-cochée.` };
  for (const [g] of new Map(nouvelles.filter((l) => l.role === "CHOIX").map((l) => [l.groupe!, 1]))) {
    if (nouvelles.filter((l) => l.role === "CHOIX" && l.groupe === g).length < 2) return { ok: false, error: `Groupe « ${g} » : il faut au moins deux options au choix (une seule = BASE).` };
  }
  const regles = reglesOptions(nouvelles);
  const ctxAvant = contexteOptions(q.lignes, q.aiDraft);
  const plage = calculerMontants(nouvelles, { recommandee: ctxAvant.recommandee, rabais: ctxAvant.rabais });
  const v = validerSelection(regles, plage.recommande.ids);
  if ("erreur" in v) return { ok: false, error: `Configuration impossible à signer : ${v.erreur}` };

  // Brouillon : mêmes rôles, par numéro (la regénération recrée les lignes à partir du brouillon).
  const ai = (q.aiDraft && typeof q.aiDraft === "object" ? q.aiDraft : {}) as { draft?: SoumissionDraft; details?: unknown[]; markup?: number };
  const parNumero = new Map(nouvelles.map((l) => [numeroOption(l.description), l]));
  const draft = ai.draft?.options?.length
    ? { ...ai.draft, options: ai.draft.options.map((o) => { const l = parNumero.get(o.numero); return l ? { ...o, role: l.role, groupe: l.groupe, requiert: l.requiert, parDefaut: l.parDefaut } : o; }) }
    : null;

  // L2A-29 : le client a pu signer depuis la lecture. Condition « pas signée » DANS la transaction (la ligne du devis
  // est verrouillée par l'updateMany) : 0 ligne → rien n'est écrit, sa signature gagne.
  const signeeEntreTemps = await db.$transaction(async (tx) => {
    const libre = await tx.quote.updateMany({ where: { id: quoteId, signedAt: null }, data: { updatedAt: new Date() } });
    if (libre.count !== 1) return true;
    for (const l of nouvelles) await tx.quoteLineItem.update({ where: { id: l.id }, data: { role: l.role, groupe: l.groupe, requiert: l.requiert ?? [], parDefaut: !!l.parDefaut } });
    if (draft) await tx.quote.update({ where: { id: quoteId }, data: { aiDraft: { ...ai, draft } as object } });
    return false;
  });
  if (signeeEntreTemps) return { ok: false, error: "Le client vient de SIGNER cette soumission : rien n'a été changé (options retenues figées)." };
  await recalculerTotauxDevis(db, quoteId);

  // PDF refait seulement s'il peut l'être (règle de la regénération : brouillon jamais ouvert par le client).
  let pdfRefait = false;
  let note = "";
  const { refusRegeneration } = await import("@/lib/estimate/generer-soumission");
  const motif = refusRegeneration({ status: q.status, signedAt: q.signedAt, brouillonAnnuleLe: q.brouillonAnnuleLe, vues: q._count.vues });
  // Lignes modifiées à la main depuis la génération (devis_modifier_ligne) : regénérer les remettrait au brouillon.
  const attendues = draft ? lignesDevis(draft as never).map((l) => `${l.description}|${l.montant}`) : [];
  const actuelles = q.lignes.map((l) => `${l.description}|${Number(l.montant)}`);
  const lignesModifiees = !!draft && JSON.stringify(attendues) !== JSON.stringify(actuelles);
  if (!draft) note = "Pas de brouillon enregistré : PDF non refait (la page de signature suit les nouveaux rôles).";
  else if (lignesModifiees) note = "PDF non refait : les lignes du devis ont été modifiées depuis la génération (regénérer les remettrait comme dans le brouillon). La page de signature et le contrat suivent déjà les nouveaux rôles.";
  else if (motif) note = `PDF non refait (${motif}) : la page de signature et le contrat suivent déjà les nouveaux rôles.`;
  else {
    const { regenererSoumissionPour } = await import("@/lib/soumission-generation");
    const r = await regenererSoumissionPour(user, quoteId, structuredClone(draft) as SoumissionDraft, (ai.details?.length ? ai.details : null) as never, ai.markup, q.typeSoumission ?? "EXTERIEUR");
    if (r.ok) {
      pdfRefait = true;
      if (q.estimationDetails != null && !ai.details?.length) await db.quote.update({ where: { id: quoteId }, data: { estimationDetails: q.estimationDetails as object } });
      note = "PDF refait (même numéro, même lien).";
    } else note = `Rôles enregistrés, mais PDF non refait : ${r.error ?? "erreur"}.`;
  }
  const contrat = await db.contratSoumission.findUnique({ where: { quoteId }, select: { empreinteValidee: true } });
  if (contrat?.empreinteValidee) note += " Contrat à revalider (contrat_valider).";

  await recordAudit({
    entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user,
    summary: `Options configurées : ${nouvelles.map((l) => `${numeroOption(l.description)}=${l.role}${l.groupe ? `(${l.groupe})` : ""}${l.requiert?.length ? `↦${l.requiert.join("/")}` : ""}${l.parDefaut ? "*" : ""}`).join(" ")}`,
  });
  // Montants relus APRÈS l'écriture (et l'éventuelle regénération, qui recrée les lignes depuis le brouillon).
  const relu = await db.quote.findUnique({ where: { id: quoteId }, select: { aiDraft: true, lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true } } } });
  const c = contexteOptions(relu?.lignes ?? q.lignes, relu?.aiDraft ?? q.aiDraft);
  const fin = calculerMontants(c.lignes, { structure: c.structure, recommandee: c.recommandee, versements: c.versements, rabais: c.rabais });
  return { ok: true, montants: { min: fin.min.ttc, recommande: fin.recommande.ttc, max: fin.max.ttc }, pdfRefait, note: note.trim() };
}
