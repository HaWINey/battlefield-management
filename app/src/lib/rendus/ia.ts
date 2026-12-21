/**
 * Rendus IA : logique sortie des routes `/api/ai/rendu*` (lot 2 multi-soumissions), partagée par les routes (écran,
 * inchangé) et par les actions serveur du connecteur (`app/(app)/rendus/actions.ts`).
 *
 * Mêmes garde-fous partout : catalogue des modèles (lib/modeles-rendu.ts), budget et limites tirés de l'AuditLog
 * (lib/rendu-budget.ts via lancerRenduOpenRouter), coût IA journalisé, fichiers temporaires de 7 jours
 * (lib/rendu-fichiers.ts), enregistrement dans « Rendus IA › {lead ou client} ».
 * Le contrôle de rôle et de fonction (ia_visualiseur) reste celui de l'appelant (route ou action()).
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { creerRendu } from "@/lib/replicate";
import { MODELES, MESSAGE_REPLICATE_INDISPONIBLE, choisirModele, type TacheRendu, type QualiteRendu } from "@/lib/modeles-rendu";
import { verifierLimite } from "@/lib/rate-limit";
import { lancerRenduOpenRouter, type ReponseRendu } from "@/lib/rendu-execution";
import { trouverRenduJournalise } from "@/lib/rendu-budget";
import { cleRendu, lireRenduDataUri, nomDepuisUrl, URL_RENDU_LOCAL } from "@/lib/rendu-fichiers";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { cleTeleversement, nouvelleCle, stockage } from "@/lib/storage";
import { estHeic, versionAffichable } from "@/lib/images/heic";
import { DOSSIER_RENDUS } from "@/lib/rendus/lister";
import { consigneRetouche, consigneRetoucheSeule, LONGUEUR_MAX_CONSIGNE, nomRenduEnregistre } from "@/lib/rendus/regles";

type Utilisateur = { id: string; name?: string | null; email?: string | null };
export type Echec = { ok: false; status: number; error: string };

/** Réponse du chemin Replicate (le navigateur sonde ensuite /api/ai/rendu/status). */
export interface ReponseReplicate {
  ok: true;
  id: string;
  status: string;
  modele: unknown;
  coutUsd: unknown;
  dureeMs: unknown;
}

/** Chemin Replicate : limite en mémoire par utilisateur (inchangée). Chemin OpenRouter : limites de l'AuditLog. */
const MAX_PAR_HEURE = Number(process.env.RENDU_MAX_PAR_HEURE ?? 30);
const FENETRE_MS = 60 * 60 * 1000;

/** Photo reçue → JPEG 1280 px max, qualité 82 (identique pour les deux fournisseurs). */
export async function photoCompressee(buf: Buffer): Promise<{ jpeg: Buffer; dataUri: string }> {
  const jpeg = await sharp(buf).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  return { jpeg, dataUri: `data:image/jpeg;base64,${jpeg.toString("base64")}` };
}

/**
 * Lance un rendu IA à partir d'une photo (octets) + des critères. OpenRouter : synchrone, `output` = URL locale du
 * JPEG (servie par /api/ai/rendu/fichier/[nom]). Replicate : refusé (compte sans paiement), chemin gardé tel quel.
 */
export async function lancerRendu(
  user: Utilisateur,
  e: { photo: Buffer; prompt: string; tache?: string; qualite?: string },
): Promise<{ ok: true; reponse: ReponseRendu | ReponseReplicate } | Echec> {
  const prompt = e.prompt.trim();
  const tacheRaw = (e.tache ?? "").trim();
  if (tacheRaw && !(tacheRaw in MODELES)) {
    return { ok: false, status: 400, error: `Tâche de rendu inconnue : « ${tacheRaw} ». Tâches disponibles : ${Object.keys(MODELES).join(", ")}.` };
  }
  const tache = (tacheRaw || undefined) as TacheRendu | undefined;
  const qualite: QualiteRendu = (e.qualite ?? "").trim() === "haute" ? "haute" : "normale";

  // Modèle retenu → garde-fou : refuse l'absence d'instruction si le modèle en exige une.
  const { cle, modele } = choisirModele({ tache, qualite });
  // Le compte Replicate n'a aucun moyen de paiement : tout modèle Replicate échouait chez lui. Refus net, avant tout traitement.
  if (modele.fournisseur === "replicate") return { ok: false, status: 503, error: MESSAGE_REPLICATE_INDISPONIBLE };
  if (modele.besoinInstruction && !prompt) return { ok: false, status: 400, error: "Décrivez le rendu souhaité (ce modèle exige une instruction)." };

  // ── Chemin OpenRouter (crédit d'un tiers : garde-fous AuditLog + réserve). La photo d'origine compressée est
  // conservée comme référence des retouches.
  if (modele.fournisseur === "openrouter") {
    const photo = await photoCompressee(e.photo);
    const r = await lancerRenduOpenRouter({
      user,
      cle,
      // Remodelage / vider / aménagement : souhaits encadrés par la consigne du type.
      prompt: modele.consigne ? modele.consigne(prompt) : prompt,
      images: [photo.dataUri],
      lignee: { source: null, parent: null, profondeur: 0, consigne: null },
      sourceAEcrire: photo.jpeg,
    });
    return r.ok ? { ok: true, reponse: r.reponse } : r;
  }

  // ── Chemin Replicate (inchangé) ──
  if (!process.env.REPLICATE_API_TOKEN) return { ok: false, status: 503, error: "REPLICATE_API_TOKEN non configurée (à ajouter dans .env)." };
  const limite = verifierLimite(`rendu:${user.id}`, MAX_PAR_HEURE, FENETRE_MS);
  if (!limite.ok) {
    const minutes = Math.max(1, Math.ceil(limite.resteMs / 60000));
    return { ok: false, status: 429, error: `Limite atteinte : ${MAX_PAR_HEURE} rendus par heure. Réessayez dans environ ${minutes} minute${minutes > 1 ? "s" : ""}.` };
  }
  const { dataUri } = await photoCompressee(e.photo);
  const lance = await creerRendu({ image: dataUri, instruction: prompt, tache, qualite });
  return { ok: true, reponse: { ok: true, id: lance.prediction.id, status: lance.prediction.status, modele: lance.modele, coutUsd: lance.coutUsd, dureeMs: lance.dureeMs } };
}

/**
 * Retouche d'une version TEMPORAIRE (URL /api/ai/rendu/fichier/… ou son nom) : l'utilisateur écrit seulement ce qu'il
 * veut changer. Le modèle, la photo d'origine et la profondeur viennent de l'AuditLog, jamais de l'appelant.
 * Deux images de référence, dans l'ordre : [photo d'origine, version courante] (3× moins de dérive qu'une seule).
 * Une retouche est un rendu complet : mêmes garde-fous, même coût ; elle crée un NOUVEAU fichier.
 */
export async function retoucherRendu(user: Utilisateur, e: { base: string; changement: string }): Promise<{ ok: true; reponse: ReponseRendu } | Echec> {
  const changement = e.changement.trim();
  const nomBase = nomDepuisUrl(e.base) ?? nomDepuisUrl(URL_RENDU_LOCAL + e.base);
  if (!nomBase) return { ok: false, status: 400, error: "Version à retoucher introuvable." };
  const refus = refusConsigne(changement);
  if (refus) return refus;

  const base = await trouverRenduJournalise(nomBase);
  if (!base) return { ok: false, status: 404, error: "Cette version ne peut pas être retouchée (rendu inconnu ou antérieur aux retouches) — regénérez le rendu." };
  if (!base.source) return { ok: false, status: 404, error: "Photo d'origine introuvable pour cette version — regénérez le rendu." };
  const [imageSource, imageBase] = await Promise.all([lireRenduDataUri(base.source), lireRenduDataUri(nomBase)]);
  if (!imageSource || !imageBase) return { ok: false, status: 410, error: "Les fichiers de ce rendu ont expiré (plus de 7 jours) — regénérez le rendu." };

  const r = await lancerRenduOpenRouter({
    user,
    cle: base.cle, // même modèle, même tâche que la version retouchée
    prompt: consigneRetouche(changement),
    images: [imageSource, imageBase],
    lignee: { source: base.source, parent: nomBase, profondeur: base.profondeur + 1, consigne: changement },
  });
  return r.ok ? { ok: true, reponse: r.reponse } : r;
}

function refusConsigne(changement: string): Echec | null {
  if (changement.length < 3) return { ok: false, status: 400, error: "Décrivez ce que vous voulez changer (ex. « rends les armoires plus foncées »)." };
  if (changement.length > LONGUEUR_MAX_CONSIGNE) {
    return { ok: false, status: 400, error: `Consigne trop longue (${LONGUEUR_MAX_CONSIGNE} caractères max.) — décrivez seulement le changement.` };
  }
  return null;
}

/** Image d'un Document de l'organisation (photo ou rendu enregistré), HEIC converti. null si ce n'est pas une image lisible. */
export async function imageDuDocument(id: string): Promise<{ doc: { id: string; nom: string; type: string | null; leadId: string | null; clientId: string | null; projectId: string | null }; octets: Buffer } | null> {
  const doc = await (await prismaOrg()).db.document.findUnique({
    where: { id },
    select: { id: true, nom: true, type: true, cheminFichier: true, leadId: true, clientId: true, projectId: true },
  });
  if (!doc) return null;
  const heic = estHeic(doc.type, doc.cheminFichier);
  if (!heic && !(doc.type ?? "").startsWith("image/") && !/\.(jpe?g|png|webp|gif|avif|tiff?)$/i.test(doc.cheminFichier)) return null;
  const cle = heic ? await versionAffichable(doc.cheminFichier).catch(() => null) : cleTeleversement(doc.cheminFichier);
  const octets = cle ? await stockage().get(cle).catch(() => null) : null;
  if (!octets) return null;
  return { doc: { id: doc.id, nom: doc.nom, type: doc.type, leadId: doc.leadId, clientId: doc.clientId, projectId: doc.projectId }, octets };
}

/**
 * Retouche d'un rendu DÉJÀ ENREGISTRÉ (Document) : sa lignée temporaire n'est plus connue, il devient la référence.
 * Une seule image de référence ; la photo (le rendu enregistré) est conservée comme « photo d'origine » des
 * retouches suivantes (chaîne habituelle à deux images ensuite).
 */
export async function retoucherDocument(user: Utilisateur, e: { documentId: string; changement: string }): Promise<{ ok: true; reponse: ReponseRendu } | Echec> {
  const changement = e.changement.trim();
  const refus = refusConsigne(changement);
  if (refus) return refus;
  const img = await imageDuDocument(e.documentId);
  if (!img) return { ok: false, status: 404, error: "Image introuvable (ou pas une image)." };
  const { cle } = choisirModele({});
  const photo = await photoCompressee(img.octets);
  const r = await lancerRenduOpenRouter({
    user,
    cle,
    prompt: consigneRetoucheSeule(changement),
    images: [photo.dataUri],
    lignee: { source: null, parent: null, profondeur: 1, consigne: changement },
    sourceAEcrire: photo.jpeg,
  });
  return r.ok ? { ok: true, reponse: r.reponse } : r;
}

/** Seule source distante autorisée : les fichiers de sortie Replicate (replicate.delivery et sous-domaines) — anti-SSRF. */
function urlReplicateAutorisee(brute: string): URL | null {
  let u: URL;
  try {
    u = new URL(brute);
  } catch {
    return null;
  }
  const hote = u.hostname.toLowerCase();
  const domaineOk = hote === "replicate.delivery" || hote.endsWith(".replicate.delivery");
  return u.protocol === "https:" && domaineOk && !u.port && !u.username && !u.password ? u : null;
}

/** Taille max d'un rendu téléchargé (les rendus font ~0,3-3 Mo). */
const TAILLE_MAX = 25 * 1024 * 1024;

/**
 * Enregistre un rendu IA comme Document, classé dans « Rendus IA › {lead ou client} ». Exactement UNE fiche : lead,
 * client ou projet (projet = dossier de son client, Document.projectId posé). Sources : URL locale (ou nom) d'un
 * rendu OpenRouter, ou fichier Replicate (téléchargé). Planche : du même dossier, sinon refus.
 */
export async function enregistrerRendu(
  user: Utilisateur,
  e: { url: string; leadId?: string; clientId?: string; projectId?: string; piece?: string; plancheId?: string },
): Promise<{ ok: true; id: string; folder: string } | Echec> {
  const leadId = e.leadId ?? "";
  const clientIdBrut = e.clientId ?? "";
  const projectId = e.projectId ?? "";
  const piece = (e.piece ?? "").slice(0, 60);
  const plancheId = e.plancheId ?? "";
  const nbFiches = [leadId, clientIdBrut, projectId].filter(Boolean).length;
  if (!e.url || nbFiches !== 1) return { ok: false, status: 400, error: "Rendu et lead (ou client) requis" };

  // Rendu local (OpenRouter) ou fichier Replicate — rien d'autre.
  const nomLocal = nomDepuisUrl(e.url) ?? nomDepuisUrl(URL_RENDU_LOCAL + e.url);
  const urlDistante = nomLocal ? null : urlReplicateAutorisee(e.url);
  if (!nomLocal && !urlDistante) {
    return { ok: false, status: 400, error: "Adresse de rendu refusée : seuls les rendus du CRM et de Replicate peuvent être enregistrés." };
  }

  // Fiche cible, lue dans l'organisation courante (prismaOrg) : un id d'une autre entreprise est introuvable.
  const db = (await prismaOrg()).db;
  const fiche = leadId
    ? await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true } }).then((l) => l && { nom: l.title, leadId: l.id, clientId: null as string | null, projectId: null as string | null })
    : projectId
      ? await db.project.findUnique({ where: { id: projectId }, select: { id: true, clientId: true, client: { select: { name: true } } } }).then((p) => p && { nom: p.client.name, leadId: null, clientId: p.clientId, projectId: p.id })
      : await db.client.findUnique({ where: { id: clientIdBrut }, select: { id: true, name: true } }).then((c) => c && { nom: c.name, leadId: null, clientId: c.id, projectId: null });
  if (!fiche) return { ok: false, status: 404, error: leadId ? "Lead introuvable" : projectId ? "Projet introuvable" : "Client introuvable" };
  // Planche de matériaux (étape ②) : du même dossier, sinon refus (jamais un rendu attaché au dossier d'un autre client).
  if (plancheId) {
    const pl = await db.plancheMateriaux.findUnique({ where: { id: plancheId }, select: { leadId: true, clientId: true, lead: { select: { clientId: true } } } });
    const memeDossier = pl && (fiche.leadId ? pl.leadId === fiche.leadId : pl.clientId === fiche.clientId || pl.lead?.clientId === fiche.clientId);
    if (!memeDossier) return { ok: false, status: 404, error: "Planche de matériaux introuvable dans ce dossier" };
  }

  let buf: Buffer;
  let ct: string;
  if (nomLocal) {
    const cle = await cleRendu(nomLocal);
    const lu = cle ? await stockage().get(cle).catch(() => null) : null;
    if (!lu) return { ok: false, status: 404, error: "Le rendu n'est plus disponible — regénérez-le." };
    buf = lu;
    ct = "image/jpeg";
  } else {
    // redirect: "error" — une redirection pourrait mener hors de replicate.delivery.
    const resp = await fetch(urlDistante!, { redirect: "error", signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!resp?.ok) return { ok: false, status: 502, error: "Le rendu n'est plus disponible — regénérez-le." };
    ct = resp.headers.get("content-type") || "";
    if (!ct.startsWith("image/")) return { ok: false, status: 502, error: "Le fichier reçu n'est pas une image." };
    if (Number(resp.headers.get("content-length") ?? 0) > TAILLE_MAX) return { ok: false, status: 413, error: "Rendu trop volumineux." };
    buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length > TAILLE_MAX) return { ok: false, status: 413, error: "Rendu trop volumineux." };
  }
  const ext = ct.includes("png") ? ".png" : ct.includes("jpeg") || ct.includes("jpg") ? ".jpg" : ".webp";

  const storedName = await nouvelleCle(`${randomUUID()}${ext}`);
  await stockage().put(storedName, buf, ct);

  // Dossier racine « Rendus IA » → sous-dossier du lead ou du client (find-or-create).
  const orgId = await getOrgId();
  const parent =
    (await db.folder.findFirst({ where: { nom: DOSSIER_RENDUS, parentId: null } })) ??
    (await db.folder.create({ data: { organizationId: orgId, nom: DOSSIER_RENDUS, parentId: null, createdById: user.id } }));
  const dossier =
    (await db.folder.findFirst({ where: { nom: fiche.nom, parentId: parent.id } })) ??
    (await db.folder.create({ data: { organizationId: orgId, nom: fiche.nom, parentId: parent.id, createdById: user.id } }));

  const doc = await db.document.create({
    data: {
      organizationId: orgId,
      nom: nomRenduEnregistre(piece, new Date(), ext),
      cheminFichier: storedName,
      type: ct,
      taille: buf.length,
      categorie: "PHOTO",
      folderId: dossier.id,
      leadId: fiche.leadId,
      clientId: fiche.clientId,
      projectId: fiche.projectId,
      uploadedById: user.id,
    },
  });

  if (plancheId) await db.plancheMateriaux.update({ where: { id: plancheId }, data: { renduIds: { push: doc.id } } });
  return { ok: true, id: doc.id, folder: `${DOSSIER_RENDUS} › ${fiche.nom}` };
}
