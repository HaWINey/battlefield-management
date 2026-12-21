/**
 * Plan 25 : écrire le contenu du PDF détaillé (action soumission.contenuModifier). Module SANS "use server" : le rôle est
 * vérifié par action().
 *
 * - Soumission tirée d'une estimation : le contenu va sur l'estimation (source, suit les nouvelles versions) ; refusé si
 *   l'estimation est verrouillée (soumission envoyée) → nouvelle version de l'estimation.
 * - Soumission sans estimation : le contenu va dans le brouillon du devis (aiDraft.draft.contenu) ; seulement pour un
 *   brouillon jamais ouvert par le client.
 * - Brouillon jamais ouvert : le PDF est refait au MÊME numéro et au MÊME lien (sauf `regenerer: false`). Une
 *   régénération refusée remet le contenu d'avant (rien n'est à moitié écrit). Soumission envoyée, ouverte ou signée :
 *   rien n'est touché (son lien reste le même, règle de l'admin). N'envoie jamais rien.
 */
import { Prisma } from "@prisma/client";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { prismaOrg } from "@/lib/organisation/db";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { forfaitValide } from "@/lib/soumission-choix";
import {
  appliquerOption, appliquerSoumission, contenuDeLEstimation, erreurContenu, lireContenu, numerosAjouts, validerOption, validerSoumission,
  type ContenuOption, type ContenuPdf, type ImagePdf,
} from "./contenu-pdf";

export interface SaisieContenu {
  estimationId?: string | null;
  quoteId?: string | null;
  soumission?: unknown;
  /** [{ numero, …champs de l'option }] */
  options?: unknown;
  /** Défaut true : refaire le PDF d'un brouillon jamais ouvert. */
  regenerer?: boolean | null;
}

export type ResultatContenu =
  | { ok: true; ou: "estimation" | "brouillon"; pdfRefait: boolean; note: string; parties: number[]; ajouts: Record<string, number>; rabaisEnsemble: number | null; numero?: string }
  | { ok: false; error: string };

export async function modifierContenu(user: AuditUser, a: SaisieContenu): Promise<ResultatContenu> {
  const { db } = await prismaOrg();
  const avecOptions = { options: { orderBy: { numero: "asc" as const }, select: { id: true, numero: true, contenuPdf: true } } };
  let e = a.estimationId ? await db.estimate.findFirst({ where: { id: a.estimationId }, select: { id: true, statut: true, quoteId: true, contenuPdf: true, ...avecOptions } }) : null;
  if (a.estimationId && !e) return { ok: false, error: "Estimation introuvable." };
  const quoteId = e?.quoteId ?? a.quoteId ?? null;
  const q = quoteId
    ? await db.quote.findFirst({ where: { id: quoteId }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, aiDraft: true, _count: { select: { vues: true } } } })
    : null;
  if (quoteId && !q) return { ok: false, error: "Soumission introuvable." };
  if (!e && q) e = await db.estimate.findFirst({ where: { quoteId: q.id }, orderBy: { version: "desc" }, select: { id: true, statut: true, quoteId: true, contenuPdf: true, ...avecOptions } });
  if (!e && !q) return { ok: false, error: "Indiquez estimationId ou quoteId." };
  if (q?.signedAt) return { ok: false, error: `${q.numero} est signée : son contenu est figé.` };

  const { refusRegeneration } = await import("@/lib/estimate/generer-soumission");
  const refus = q ? refusRegeneration({ status: q.status, signedAt: q.signedAt, brouillonAnnuleLe: q.brouillonAnnuleLe, vues: q._count.vues }) : null;
  if (e?.statut === "VERROUILLE") return { ok: false, error: "Estimation verrouillée (soumission envoyée au client) : créez une nouvelle version de l'estimation (estimation_nouvelle_version), puis modifiez son contenu." };
  if (!e && refus) return { ok: false, error: `${refus} Le contenu d'une soumission sans estimation se change seulement tant que le brouillon n'a jamais été ouvert.` };

  // ── Saisie ─────────────────────────────────────────────────────────────────
  const patchS = a.soumission === undefined || a.soumission === null ? null : validerSoumission(a.soumission);
  if (patchS && !patchS.ok) return { ok: false, error: patchS.erreur };
  if (a.options != null && !Array.isArray(a.options)) return { ok: false, error: "options : liste [{ numero, … }] attendue." };
  const patchsO: { numero: number; patch: Partial<Record<keyof ContenuOption, unknown>> }[] = [];
  for (const [i, o] of ((a.options as unknown[] | null) ?? []).entries()) {
    const numero = (o as { numero?: unknown })?.numero;
    if (!Number.isInteger(numero)) return { ok: false, error: `options[${i}].numero : numéro de l'option (1, 2…) obligatoire.` };
    const v = validerOption(o, `options[${i}] (option ${numero})`);
    if (!v.ok) return { ok: false, error: v.erreur };
    delete (v.valeur as Record<string, unknown>).numero;
    patchsO.push({ numero: numero as number, patch: v.valeur });
  }
  if (!patchS && !patchsO.length) return { ok: false, error: "Rien à modifier : donnez `soumission` et/ou `options`." };

  const ai = (q?.aiDraft && typeof q.aiDraft === "object" ? q.aiDraft : {}) as { draft?: SoumissionDraft };
  const draft = ai.draft ?? null;
  const numeros = e ? e.options.map((o) => o.numero) : (draft?.options ?? []).map((o) => o.numero);
  for (const p of patchsO) if (!numeros.includes(p.numero)) return { ok: false, error: `L'option ${p.numero} n'existe pas (options : ${numeros.join(", ") || "aucune"}).` };

  // ── Nouveau contenu ────────────────────────────────────────────────────────
  const avant: ContenuPdf | null = (e ? contenuDeLEstimation(e) : null) ?? lireContenu(draft?.contenu ?? null);
  const options: Record<string, ContenuOption> = { ...(avant?.options ?? {}) };
  for (const p of patchsO) {
    const o = appliquerOption(options[String(p.numero)], p.patch);
    if (Object.keys(o).length) options[String(p.numero)] = o; else delete options[String(p.numero)];
  }
  const soumission = patchS?.ok ? appliquerSoumission(avant?.soumission, patchS.valeur) : avant?.soumission;
  const nouveau = lireContenu({ soumission, options });

  // Vérifications : parents, rabais (avec les prix du brouillon s'il existe), bloc Matériaux, images du dossier.
  const optsVerif = draft?.options?.length ? draft.options : numeros.map((numero) => ({ numero, ht: Number.POSITIVE_INFINITY }));
  const erreur = erreurContenu({ options: optsVerif, forfait: e ? null : forfaitValide(draft ?? ({ options: [] } as never)), contenu: nouveau });
  if (erreur) return { ok: false, error: erreur };
  const blocs = [...new Set(Object.values(nouveau?.options ?? {}).map((o) => o.materiauxId).filter((x): x is string => !!x))];
  for (const id of blocs) if (!(await db.blocMateriaux.findFirst({ where: { id }, select: { id: true } }))) return { ok: false, error: `Bloc Matériaux ${id} introuvable (blocsMateriaux.lister, ou blocs_materiaux.creer).` };
  const images: ImagePdf[] = [...(nouveau?.soumission?.imageCouverture ? [nouveau.soumission.imageCouverture] : []), ...(nouveau?.soumission?.photosAvant ?? []), ...Object.values(nouveau?.options ?? {}).flatMap((o) => o.images ?? [])];
  for (const im of images.filter((x) => x.source !== "configurateur")) {
    if (!(await db.document.findFirst({ where: { id: im.ref }, select: { id: true } }))) return { ok: false, error: `Image ${im.source} « ${im.ref} » introuvable (id d'un Document du dossier : rendus_lister ou fichiers_crm).` };
  }
  // Vues du configurateur : le configurateur doit exister (cette entreprise) et avoir cette vue.
  for (const im of images.filter((x) => x.source === "configurateur" && x.configurateurId)) {
    const c = await db.configurateur.findFirst({ where: { id: im.configurateurId! }, select: { id: true, version: true } });
    if (!c) return { ok: false, error: `Configurateur ${im.configurateurId} introuvable.` };
    const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: c.id, version: c.version } }, select: { scene: true } });
    const vues = ((v?.scene as { vues?: { id: string }[] } | null)?.vues ?? []).map((x) => x.id);
    if (!vues.includes(im.ref)) return { ok: false, error: `Le configurateur ${im.configurateurId} n'a pas de vue « ${im.ref} » (vues : ${vues.join(", ") || "aucune"}).` };
  }

  // ── Écriture ───────────────────────────────────────────────────────────────
  const ecrire = async (c: ContenuPdf | null) => {
    if (e) {
      await db.$transaction([
        db.estimate.update({ where: { id: e.id }, data: { contenuPdf: (c?.soumission ?? Prisma.DbNull) as never } }),
        ...e.options.map((o) => db.estimateOption.update({ where: { id: o.id }, data: { contenuPdf: (c?.options?.[String(o.numero)] ?? Prisma.DbNull) as never } })),
      ]);
    } else if (q && draft) {
      const d = { ...draft, ...(c ? { contenu: c } : {}) };
      if (!c) delete d.contenu;
      await db.quote.update({ where: { id: q.id }, data: { aiDraft: { ...ai, draft: d } as object } });
    }
  };
  await ecrire(nouveau);

  let pdfRefait = false;
  let note = e ? "Contenu enregistré sur l'estimation (il suit les nouvelles versions)." : "Contenu enregistré dans le brouillon de la soumission.";
  if (q && !refus && a.regenerer !== false) {
    const { regenererSoumissionBrouillon } = await import("@/lib/estimate/generer-soumission");
    const r = await regenererSoumissionBrouillon(user, q.id);
    if (!r.ok) {
      await ecrire(avant);
      return { ok: false, error: `PDF non refait, contenu remis comme avant : ${r.error ?? "erreur"}` };
    }
    pdfRefait = true;
    note += ` PDF de ${q.numero} refait (même numéro, même lien). Vérifier avec soumission_voir_pages.`;
  } else if (q && refus) note += ` PDF de ${q.numero} NON refait (${refus}) : le contenu servira à la prochaine soumission (nouvelle version).`;
  else if (q) note += " PDF non refait (regenerer: false).";
  else note += " Aucune soumission générée : le contenu sera dans le PDF à generer_soumission.";

  await recordAudit({
    entityType: "QUOTE", entityId: q?.id ?? e!.id, action: "UPDATE", user,
    summary: `Contenu du PDF détaillé modifié${patchS ? " (soumission)" : ""}${patchsO.length ? ` (options ${patchsO.map((p) => p.numero).join(", ")})` : ""}`,
  });
  const ajouts = numerosAjouts(nouveau);
  return {
    ok: true, ou: e ? "estimation" : "brouillon", pdfRefait, note, numero: q?.numero,
    parties: numeros.filter((n) => !ajouts.has(n)),
    ajouts: Object.fromEntries([...ajouts].map((n) => [String(n), nouveau!.options![String(n)].parent!])),
    rabaisEnsemble: nouveau?.soumission?.rabaisEnsemble ?? null,
  };
}

/** Lecture du contenu (soumission ou estimation) : ce que le PDF détaillé imprimera. */
export async function lireContenuSoumission(a: { estimationId?: string | null; quoteId?: string | null }): Promise<{ ok: true; contenu: ContenuPdf | null; source: "estimation" | "brouillon" } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const e = a.estimationId
    ? await db.estimate.findFirst({ where: { id: a.estimationId }, select: { contenuPdf: true, options: { select: { numero: true, contenuPdf: true } } } })
    : a.quoteId ? await db.estimate.findFirst({ where: { quoteId: a.quoteId }, orderBy: { version: "desc" }, select: { contenuPdf: true, options: { select: { numero: true, contenuPdf: true } } } }) : null;
  if (e) return { ok: true, contenu: contenuDeLEstimation(e), source: "estimation" };
  if (!a.quoteId) return { ok: false, error: "Estimation introuvable." };
  const q = await db.quote.findFirst({ where: { id: a.quoteId }, select: { aiDraft: true } });
  if (!q) return { ok: false, error: "Soumission introuvable." };
  return { ok: true, contenu: lireContenu((q.aiDraft as { draft?: { contenu?: unknown } } | null)?.draft?.contenu ?? null), source: "brouillon" };
}
