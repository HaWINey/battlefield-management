"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { getOrgId } from "@/lib/organisation/contexte";
import { enregistrerValeursMarque, lireBrandKit, majBrandKit, schemaValeursMarque } from "@/lib/marque/brandkit";
import { enregistrerFichierMarque, estFichierMarque, type FichierMarque } from "@/lib/marque/serveur";
import { extraireMarque, iconeEnPng, lireFichiersGuide, logoEnPng } from "@/lib/marque/extraction-serveur";
import { estWoff2, PREFIXE_FICHIER } from "@/lib/marque/polices";
import { UrlRefusee } from "@/lib/marque/site-sur";
import type { Proposition } from "@/lib/marque/extraction";

/**
 * Image de marque de l'organisation ACTIVE (module 13 T13.7) — ADMIN de l'organisation. Les fichiers vont au
 * stockage de l'organisation (lib/storage, clés « <orgId>/marque/… ») ; le BrandKit est une table d'organisation.
 */

const EXTENSION: Record<string, string> = {
  "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/svg+xml": ".svg", "font/woff2": ".woff2",
};


export const analyserGuideMarque = action({ nom: "marque.analyser", roles: ["ADMIN"] }, () => async (user, fd: FormData) => {
  const org = await getOrgId();
  const fichiers = await lireFichiersGuide(fd, "guide");
  if (typeof fichiers === "string") return { ok: false, error: fichiers };
  const url = String(fd.get("url") ?? "").trim() || null;
  if (fichiers.length === 0 && !url) return { ok: false, error: "Déposez un guide (PDF, image, SVG) ou indiquez l'adresse du site." };
  if (fichiers.length > 6) return { ok: false, error: "6 fichiers au plus." };
  const ids: string[] = [];
  for (const f of fichiers) {
    ids.push(await enregistrerFichierMarque({ org, userId: user.id, nom: `Guide de marque — ${f.nom}`, type: f.type, contenu: f.contenu, extension: EXTENSION[f.type] ?? "" }));
  }
  let r;
  try {
    r = await extraireMarque({ fichiers, url });
  } catch (e) {
    if (e instanceof UrlRefusee) return { ok: false, error: e.message };
    throw e;
  }
  const avant = await lireBrandKit(org);
  await majBrandKit(org, {
    sourceDocumentIds: [...(avant?.sourceDocumentIds ?? []), ...ids].slice(-20),
    extractionIa: JSON.parse(JSON.stringify({ le: new Date().toISOString(), url, proposition: r.proposition, ia: r.ia, erreurIa: r.erreurIa })),
  });
  await recordAudit({ entityType: "ORGANISATION", entityId: org, action: "UPDATE", user, summary: `Image de marque : analyse (${fichiers.length} fichier(s)${url ? `, site ${url}` : ""})` });
  revalidatePath("/parametres/marque");
  return { ok: true, proposition: r.proposition as Proposition, erreurIa: r.erreurIa };
});

export const deposerFichierMarque = action({ nom: "marque.deposerFichier", roles: ["ADMIN"] }, () => async (user, fd: FormData) => {
  const org = await getOrgId();
  const sorte = String(fd.get("sorte") ?? "");
  if (!estFichierMarque(sorte)) return { ok: false, error: "Fichier inconnu." };
  const f = fd.get("fichier");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: "Aucun fichier." };
  if (f.size > 5 * 1024 * 1024) return { ok: false, error: "Fichier trop gros (5 Mo au plus)." };
  const brut = Buffer.from(await f.arrayBuffer());
  const s = sorte as FichierMarque;
  if (s === "police-titres" || s === "police-texte") {
    if (!estWoff2(brut)) return { ok: false, error: "Police : fichier .woff2 seulement." };
    const id = await enregistrerFichierMarque({ org, userId: user.id, nom: `Police — ${f.name.slice(0, 150)}`, type: "font/woff2", contenu: brut, extension: ".woff2" });
    await majBrandKit(org, s === "police-titres" ? { policeTitres: `${PREFIXE_FICHIER}${id}` } : { policeTexte: `${PREFIXE_FICHIER}${id}` });
  } else {
    if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(f.type)) return { ok: false, error: "Logo : PNG, JPEG, WebP ou SVG." };
    let png: Buffer;
    try {
      png = s === "icone" ? await iconeEnPng(brut) : await logoEnPng(brut);
    } catch {
      return { ok: false, error: "Image illisible." };
    }
    const id = await enregistrerFichierMarque({ org, userId: user.id, nom: `${s === "icone" ? "Icône" : s === "logo-sombre" ? "Logo (fond sombre)" : "Logo"} — ${f.name.slice(0, 150)}`, type: "image/png", contenu: png, extension: ".png" });
    await majBrandKit(org, s === "logo" ? { logoDocumentId: id } : s === "logo-sombre" ? { logoSombreDocumentId: id } : { iconeDocumentId: id });
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: org, action: "UPDATE", user, summary: `Image de marque : ${s} déposé` });
  revalidatePath("/", "layout");
  return { ok: true };
});

export const retirerFichierMarque = action({ nom: "marque.retirerFichier", roles: ["ADMIN"] }, () => async (user, sorte: string) => {
  const org = await getOrgId();
  if (!estFichierMarque(sorte)) return { ok: false, error: "Fichier inconnu." };
  const champs = { logo: { logoDocumentId: null }, "logo-sombre": { logoSombreDocumentId: null }, icone: { iconeDocumentId: null }, "police-titres": { policeTitres: null }, "police-texte": { policeTexte: null } }[sorte];
  await majBrandKit(org, champs);
  await recordAudit({ entityType: "ORGANISATION", entityId: org, action: "UPDATE", user, summary: `Image de marque : ${sorte} retiré` });
  revalidatePath("/", "layout");
  return { ok: true };
});

export const enregistrerMarque = action({ nom: "marque.enregistrer", roles: ["ADMIN"] }, () => async (user, fd: FormData) => {
  const p = schemaValeursMarque.safeParse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")));
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Formulaire invalide" };
  const org = await getOrgId();
  const avant = await lireBrandKit(org);
  const r = await enregistrerValeursMarque(org, p.data);
  if (!r.ok) return r;
  const changes: Record<string, { from: string; to: string }> = {};
  for (const k of Object.keys(p.data) as (keyof typeof p.data)[]) {
    const a = avant ? String((avant as Record<string, unknown>)[k] ?? "") : "";
    const n = String((r.kit as Record<string, unknown>)[k] ?? "");
    if (a !== n) changes[k] = { from: a, to: n };
  }
  await recordAudit({ entityType: "ORGANISATION", entityId: org, action: "UPDATE", user, summary: "Image de marque validée", changes });
  revalidatePath("/", "layout");
  return { ok: true };
});
