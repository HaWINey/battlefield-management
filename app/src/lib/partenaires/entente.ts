import { journal as journalApp, ignorerErreur } from "@/lib/journal";
/**
 * Ententes de référencement signées en ligne (demandé par l'admin le 2026-11-04).
 *
 * Parcours :
 *   1. L'IA planifie un appel (agent.ts, CONFIRMER_RDV) → planifierSuiviApresAppel() met un job
 *      APRES_APPEL_PARTENAIRE à l'heure de l'appel + 30 min.
 *   2. Ce job texte l'admin : « Appel avec X terminé? ✅ Envoyer l'entente : <lien> » (lienEnvoiEntente,
 *      signé HMAC — page /partenaire/entente/envoyer/…, un bouton, pas d'envoi sur simple GET).
 *      Même texto quand l'IA promet l'entente (action ENTENTE).
 *   3. envoyerEntente() crée l'EntentePartenaire (ENVOYEE) et courriel le partenaire (signé l'admin)
 *      avec lienSignatureEntente → page /partenaire/entente/… : il complète ses coordonnées
 *      (permis…) et signe au doigt.
 *   4. signerEntente() fige le document (htmlSigne), passe le partenaire à ACTIF, lui envoie le
 *      lien de sa copie signée; l'admin le voit dans la liste du matin (journal « Entente — … »).
 */

import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { MODELES_ENTENTE } from "@/lib/partenaires/ententes-modeles";
import { lienReferer } from "@/lib/partenaires/reference";
import { cleEntente } from "@/lib/partenaires/agent";
import { echapper, nomAgence, nomExpediteur, pourRegex, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { remplirJetons } from "@/lib/partenaires/ententes-jetons";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { urlApp } from "@/lib/config/url-app";

const expediteur = async (): Promise<IdentiteExpediteur> => (await import("@/lib/actions/partenaire-followup")).identiteExpediteur();

export const TYPE_JOB_APRES_APPEL = "APRES_APPEL_PARTENAIRE";
export const PREFIXE_JOURNAL_ENTENTE = "Entente —";
const DELAI_APRES_APPEL_MS = 30 * 60_000;

// ─── Liens signés ────────────────────────────────────────────────────────────

function hmac(message: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(message).digest("hex").slice(0, 24);
}
function egal(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
const base = () => urlApp();

export const signatureEntente = (ententeId: string) => hmac(`entente:${ententeId}`);
export const verifierSignatureEntente = (ententeId: string, sig: string) => !!sig && !!process.env.AUTH_SECRET && egal(signatureEntente(ententeId), sig);
export const lienSignatureEntente = (ententeId: string) => `${base()}/partenaire/entente/${ententeId}/${signatureEntente(ententeId)}`;

/** Lien pour l'admin (texto) : envoyer l'entente à ce partenaire. */
export const signatureEnvoi = (referrerId: string) => hmac(`envoi-entente:${referrerId}`);
export const verifierSignatureEnvoi = (referrerId: string, sig: string) => !!sig && !!process.env.AUTH_SECRET && egal(signatureEnvoi(referrerId), sig);
export const lienEnvoiEntente = (referrerId: string) => `${base()}/partenaire/entente/envoyer/${referrerId}/${signatureEnvoi(referrerId)}`;

// ─── Champs et remplissage (code pur) ────────────────────────────────────────

export interface ChampsEntente {
  nom: string;
  entreprise: string;
  /** Permis / certificat / licence / NEQ, selon le métier. */
  permis: string;
  adresse: string;
  telephone: string;
  courriel: string;
}

/** Libellé et obligation du champ « permis » selon le modèle. */
export const PERMIS: Record<string, { libelle: string; requis: boolean }> = {
  courtiers: { libelle: "Permis OACIQ ou AMF (n°)", requis: true },
  assurance: { libelle: "Certificat AMF (n°)", requis: true },
  "experts-sinistre": { libelle: "Certificat AMF (n°)", requis: true },
  demolition: { libelle: "Licence RBQ et NEQ", requis: true },
  gestionnaires: { libelle: "NEQ de l'entreprise de gestion", requis: false },
  designers: { libelle: "NEQ ou n° d'ordre / association (s'il y a lieu)", requis: false },
  inspecteurs: { libelle: "Ordre, association ou certification et n° (s'il y a lieu)", requis: false },
};

export function modelePour(type: string): string | null {
  const cle = cleEntente(type);
  return cle && MODELES_ENTENTE[cle] ? cle : null;
}

export function champsParDefaut(r: { nom: string; agence: string | null; phone: string | null; email: string | null }): ChampsEntente {
  return { nom: r.nom, entreprise: nomAgence(r.agence, r.nom) ?? r.agence ?? "", permis: "", adresse: "", telephone: r.phone ?? "", courriel: r.email ?? "" };
}

/** Erreurs de saisie (vide = OK). */
export function validerChamps(modele: string, c: ChampsEntente): string[] {
  const e: string[] = [];
  if (c.nom.trim().length < 3) e.push("Votre nom complet est requis.");
  if (!c.adresse.trim()) e.push("L'adresse est requise.");
  if (c.telephone.replace(/\D/g, "").length < 10) e.push("Un numéro de téléphone valide est requis.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.courriel.trim())) e.push("Un courriel valide est requis.");
  if (PERMIS[modele]?.requis && !c.permis.trim()) e.push(`${PERMIS[modele].libelle} : requis.`);
  return e;
}

const date = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" }).format(d);

/**
 * Document complet rempli. `signature` absent = aperçu (cases de signature du partenaire vides).
 * `envoyeeAt` = consentement de Exemple (L'admin a cliqué « Envoyer l'entente »).
 */
export function remplirEntente(
  modele: string,
  c: ChampsEntente,
  opts: { titreType: string; envoyeeAt: Date; identite: Identite; signature?: { imageDataUrl: string; at: Date; ip: string | null } },
): string {
  const m = MODELES_ENTENTE[modele];
  if (!m) throw new Error(`modèle d'entente inconnu : ${modele}`);
  // Jetons de l'entreprise remplacés AVANT les champs du partenaire (un « {{…}} » saisi par lui reste tel quel).
  let html = remplirJetons(m.html, opts.identite, { html: true });
  const representant = opts.identite.representant?.trim() || opts.identite.nom;
  const e = (s: string) => echapper(s.trim());

  // Paragraphe de la 2e partie (après « E T ») : on garde la fin « (ci-après le « X »). »
  html = html.replace(/(<div class='et'>E T<\/div><p>)(.*?)(\(ci-après[^)]*\)\.?)(<\/p>)/s, (_t, a, _milieu, fin, f) => {
    const morceaux = [`<b>${e(c.nom)}</b>`, e(opts.titreType.toLowerCase()), c.permis.trim() ? `${e(PERMIS[modele]?.libelle.replace(/\s*\(.*\)$/, "") ?? "n°")} ${e(c.permis)}` : null, c.entreprise.trim() ? e(c.entreprise) : null, e(c.adresse), e(c.telephone), e(c.courriel)];
    return `${a}${morceaux.filter(Boolean).join(", ")} ${fin}${f}`;
  });

  // Tableau des signatures.
  const sigOperatrice = `<span style="font-size:12px">Signée électroniquement par ${echapper(representant)} à l'envoi</span>`;
  const sigPart = opts.signature ? `<img src="${opts.signature.imageDataUrl}" alt="Signature" style="max-height:60px;max-width:220px" />` : "";
  const tableSig = new RegExp(`(<table class='sig'>.*?<tr><td>Nom<\\/td><td>${pourRegex(echapper(representant).replace(/'/g, "&#x27;"))}<\\/td><td>)\\[Nom\\](<\\/td><\\/tr><tr><td>Signature<\\/td><td>)(<\\/td><td>)(<\\/td><\\/tr><tr><td>Date<\\/td><td>)(<\\/td><td>)(<\\/td>)`, "s");
  html = html.replace(tableSig, (_t, a, b, c2, d, e2, f) =>
    `${a}${e(c.nom)}${b}${sigOperatrice}${c2}${sigPart}${d}${date(opts.envoyeeAt)}${e2}${opts.signature ? date(opts.signature.at) : ""}${f}`);

  // Annexe A : nom et entreprise du partenaire; le reste se remplit à la main pour chaque client.
  const debutAnnexe = html.indexOf("<div class='annexe'>");
  if (debutAnnexe >= 0) {
    let annexe = html.slice(debutAnnexe);
    annexe = annexe
      .replace(/\[nom (du|de l'|de la )[^\]]*\]/gi, e(c.nom))
      .replace(/\[(agence ou cabinet|entreprise|cabinet)\]/gi, e(c.entreprise || c.nom))
      .replace(/\[[^\]]{1,40}\]/g, "______________");
    html = html.slice(0, debutAnnexe) + annexe;
  }

  if (opts.signature) {
    const preuve = `<div style="margin:18px 0;padding:10px 14px;border:1px solid #d04c6c;border-radius:8px;font-size:12px;color:#1a1718">Signée en ligne par <b>${e(c.nom)}</b> le ${date(opts.signature.at)}${opts.signature.ip ? ` (adresse IP ${echapper(opts.signature.ip)})` : ""}. Envoyée par ${echapper(representant)}, ${echapper(opts.identite.nom)}, le ${date(opts.envoyeeAt)}.</div>`;
    html = html.replace("<div class='annexe'>", `${preuve}<div class='annexe'>`);
  }
  return html;
}

// ─── Actions ─────────────────────────────────────────────────────────────────

async function journal(referrerId: string, summary: string) {
  await (await prismaOrg()).db.auditLog
    .create({ data: { organizationId: await getOrgId(), entityType: "REFERENCEMENT", entityId: referrerId, action: "UPDATE", userId: null, userName: "Ententes", summary: `${PREFIXE_JOURNAL_ENTENTE} ${summary}`.slice(0, 1000) } })
    .catch((e) => journalApp.error("[entente] journal:", (e as Error).message));
}

export function courrielPartenaire(prenomOuNom: string, paragraphes: string[], lien: string, bouton: string, identite: IdentiteExpediteur): string {
  const p = (t: string) => `<p style="margin:0 0 14px">${echapper(t)}</p>`;
  const sig = signataire(identite);
  const { site, siteUrl } = identite.entreprise;
  return (
    `<div style="font-family:Montserrat,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a1718;max-width:600px">` +
    p(prenomOuNom ? `Bonjour ${prenomOuNom},` : "Bonjour,") +
    paragraphes.map(p).join("") +
    `<p style="margin:22px 0"><a href="${echapper(lien)}" style="display:inline-block;padding:13px 28px;background:#b23a58;color:#fff;border-radius:999px;text-decoration:none;font-weight:600">${echapper(bouton)}</a></p>` +
    `<p style="margin:18px 0 0"><strong>${echapper(sig.nom)}</strong><br/>${echapper(sig.entreprise)} · ${echapper(telephoneFormate(identite.entreprise.telephone, " "))}${site && siteUrl ? ` · <a href="${echapper(siteUrl)}" style="color:#b23a58">${echapper(site)}</a>` : ""}</p>` +
    `</div>`
  );
}

export const prenomDe = (nom: string) => {
  const p = nom.trim().split(/\s+/)[0] ?? "";
  return /^\p{Lu}\p{Ll}+/u.test(p) ? p : "";
};

export type IssueEnvoi = { ok: true; ententeId: string; deja?: boolean; lien?: string } | { ok: false; erreur: string };

/**
 * Crée l'entente et l'envoie au partenaire. Une entente ENVOYEE non signée est renvoyée (même lien).
 * `parTexto` : le partenaire nous parle par texto (L'admin, 2026-11-06 : on suit sur le canal de sa
 * première réponse) → aucun courriel; l'appelant met `lien` dans son texto.
 */
export async function envoyerEntente(referrerId: string, maintenant = new Date(), opts: { parTexto?: boolean } = {}): Promise<IssueEnvoi> {
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId } });
  if (!r) return { ok: false, erreur: "Partenaire introuvable." };
  if (!opts.parTexto && !r.email) return { ok: false, erreur: "Ce partenaire n'a pas de courriel : envoyez l'entente à la main." };
  if (r.emailOptOut) return { ok: false, erreur: "Ce partenaire est désabonné des courriels." };
  const modele = modelePour(r.type);
  if (!modele) return { ok: false, erreur: `Aucun modèle d'entente pour le métier « ${r.type} ».` };

  const signee = await (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId, statut: "SIGNEE" }, select: { id: true } });
  if (signee) return { ok: false, erreur: "Ce partenaire a déjà signé son entente." };
  let entente = await (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId, statut: "ENVOYEE" }, orderBy: { envoyeeAt: "desc" } });
  const deja = !!entente;
  if (!entente) {
    entente = await (await prismaOrg()).db.ententePartenaire.create({ data: { organizationId: await getOrgId(), referrerId, modele, statut: "ENVOYEE", envoyeeAt: maintenant } });
    // Rappels légers si elle n'est pas signée (J+5, J+12) — L'admin, 2026-11-16.
    const { planifierRelancesEntente } = await import("@/lib/partenaires/relances");
    await planifierRelancesEntente(referrerId, entente.id, maintenant).catch(ignorerErreur("partenaires/entente"));
  }

  if (opts.parTexto) {
    await journal(referrerId, `${deja ? "renvoyée" : "envoyée"} par texto à ${r.nom} (${r.phone ?? "?"}) — modèle ${modele}`);
    return { ok: true, ententeId: entente.id, deja, lien: lienSignatureEntente(entente.id) };
  }
  if (!r.email) return { ok: false, erreur: "Ce partenaire n'a pas de courriel : envoyez l'entente à la main." };

  const { sendEmail } = await import("@/lib/gmail");
  const identite = await expediteur();
  await sendEmail({
    to: r.email,
    subject: `Notre entente de référencement — ${identite.entreprise.nom}`,
    fromName: nomExpediteur(identite),
    html: courrielPartenaire(
      prenomDe(r.nom),
      [
        // Jamais « comme convenu » : le partenaire n'a souvent rien accepté encore (Sonia Essai, 2026-11-06).
        deja ? "Je vous renvoie le lien de notre entente de référencement." : "Voici notre entente de référencement, pour que vous puissiez la lire à votre rythme.",
        "Rien ne vous engage tant que vous ne l'avez pas signée.",
        "Elle est déjà remplie à votre nom : il vous reste à compléter vos coordonnées professionnelles et à la signer en ligne, au doigt ou à la souris. Ça prend environ 2 minutes, et vous en gardez une copie.",
        "Une question avant de signer? Répondez simplement à ce courriel.",
      ],
      lienSignatureEntente(entente.id),
      "Lire et signer l'entente",
      identite,
    ),
    envoi: { categorie: "PARTENAIRE", source: "entente partenaire" },
  });
  await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId, canal: "EMAIL", sens: "SORTANT", sujet: "Entente de référencement", corps: `Entente envoyée pour signature : ${lienSignatureEntente(entente.id)}` } }).catch(ignorerErreur("partenaires/entente"));
  await journal(referrerId, `${deja ? "renvoyée" : "envoyée"} à ${r.nom} (${r.email}) — modèle ${modele}`);
  return { ok: true, ententeId: entente.id, deja };
}

export type IssueSignature = { ok: true } | { ok: false; erreurs: string[] };

/** Signature par le partenaire (page publique). `signaturePng` = data URL PNG du pad. */
export async function signerEntente(
  ententeId: string,
  m: { champs: ChampsEntente; consentement: boolean; signaturePng: string; ip: string | null },
  maintenant = new Date(),
): Promise<IssueSignature> {
  const ent = await (await prismaOrg()).db.ententePartenaire.findUnique({ where: { id: ententeId }, include: { referrer: true } });
  if (!ent || ent.statut === "ANNULEE") return { ok: false, erreurs: ["Cette entente n'est plus valide. Écrivez-nous pour en recevoir une nouvelle."] };
  if (ent.statut === "SIGNEE") return { ok: false, erreurs: ["Cette entente est déjà signée."] };
  const brut = (m.champs ?? {}) as Partial<Record<keyof ChampsEntente, unknown>>;
  const txt = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);
  const champs: ChampsEntente = {
    nom: txt(brut.nom, 120),
    entreprise: txt(brut.entreprise, 160),
    permis: txt(brut.permis, 120),
    adresse: txt(brut.adresse, 240),
    telephone: txt(brut.telephone, 40),
    courriel: txt(brut.courriel, 160),
  };
  const erreurs = validerChamps(ent.modele, champs);
  if (!m.consentement) erreurs.push("Cochez la case pour confirmer que vous acceptez l'entente.");
  const png = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(m.signaturePng ?? "");
  const octets = png ? Buffer.from(png[1], "base64") : null;
  if (!octets || octets.length < 500 || octets.length > 2_000_000) erreurs.push("Signez dans le cadre avant de confirmer.");
  if (erreurs.length) return { ok: false, erreurs };

  const identite = await expediteur();
  const htmlSigne = remplirEntente(ent.modele, champs, {
    titreType: ent.referrer.type,
    envoyeeAt: ent.envoyeeAt,
    identite: identite.entreprise,
    signature: { imageDataUrl: m.signaturePng, at: maintenant, ip: m.ip },
  });
  // Le document signé DOIT contenir le nom, la signature et la preuve : si un modèle a changé et
  // que les remplacements n'ont rien trouvé, on refuse plutôt que de figer un document vide.
  if (!htmlSigne.includes('alt="Signature"') || !htmlSigne.includes("Signée en ligne par") || htmlSigne.includes("<td>[Nom]</td>")) {
    const { alerterBug } = await import("@/lib/notify-admin");
    await alerterBug("entente-modele", `Le modèle d'entente « ${ent.modele} » ne se remplit plus (signature de ${champs.nom} refusée).`);
    return { ok: false, erreurs: [`Un problème technique empêche la signature. ${signataire(identite).prenom} est prévenu et vous recontactera.`] };
  }

  const { nouvelleCle, stockage } = await import("@/lib/storage");
  const fichier = await nouvelleCle(`signature-entente-${randomUUID()}.png`);
  await stockage().put(fichier, octets!, "image/png");
  const maj = await (await prismaOrg()).db.ententePartenaire.updateMany({
    where: { id: ententeId, statut: "ENVOYEE" },
    data: { statut: "SIGNEE", champs: champs as never, htmlSigne, signataireNom: champs.nom, signaturePath: fichier, signeeIp: m.ip, signeeAt: maintenant },
  });
  if (maj.count === 0) return { ok: false, erreurs: ["Cette entente est déjà signée."] };
  await (await prismaOrg()).db.referrer.update({ where: { id: ent.referrerId }, data: { statut: "ACTIF", commission: ent.modele === "inspecteurs" || ent.modele === "experts-sinistre" ? "Sans commission (entente signée)" : "1,5 % des travaux payés (entente signée)" } });
  await journal(ent.referrerId, `signée par ${champs.nom}${champs.entreprise ? ` (${champs.entreprise})` : ""}`);
  // L'admin est prévenu tout de suite (demande du 2026-11-05 : « où voit-on quand ils ont signé? »).
  try {
    const { texterAdminSeulement } = await import("@/lib/notify-admin");
    await texterAdminSeulement(`✍️ ENTENTE SIGNÉE par ${champs.nom}${champs.entreprise ? ` (${champs.entreprise})` : ""} — ${ent.referrer.type}. Son lien « Référer un client » lui a été envoyé. ${base()}/ventes?q=${encodeURIComponent(ent.referrer.nom)}`);
  } catch (e) {
    journalApp.error("[entente] texto à l'admin:", (e as Error).message);
  }

  try {
    const { sendEmail } = await import("@/lib/gmail");
    await sendEmail({
      to: champs.courriel,
      subject: `Votre copie signée — entente de référencement ${identite.entreprise.nom}`,
      fromName: nomExpediteur(identite),
      html: courrielPartenaire(
        prenomDe(champs.nom),
        [
          "Merci, c'est signé! Bienvenue parmi nos partenaires : j'ai bien hâte de travailler avec vous.",
          "Votre copie de l'entente reste disponible au lien ci-dessous (vous pouvez l'imprimer ou l'enregistrer en PDF). L'annexe A, à la fin, est le formulaire à faire signer par chaque client que vous nous référez.",
          "Pour nous référer un client, utilisez votre lien personnel (gardez-le, il sert pour tous vos clients) : vous y inscrivez ses coordonnées et son projet, et son consentement se signe en ligne.",
          `Votre copie signée : ${lienSignatureEntente(ententeId)}`,
        ],
        lienReferer(ent.referrerId),
        "Référer un client",
        identite,
      ),
      envoi: { categorie: "PARTENAIRE", automatique: true, source: "copie signée entente partenaire" },
    });
  } catch (e) {
    journalApp.error("[entente] copie signée:", (e as Error).message);
  }
  // Texto au partenaire avec son lien « Référer un client » (demande de l'admin, 2026-11-05).
  const tel = ent.referrer.phone ?? champs.telephone;
  if (tel && tel.replace(/\D/g, "").length >= 10) {
    try {
      const { sendText, toE164 } = await import("@/lib/sms");
      const texte = `Merci d'avoir signé l'entente, bienvenue parmi nos partenaires! J'ai bien hâte de travailler avec vous. Pour nous référer un client, utilisez ce lien (gardez-le) : ${lienReferer(ent.referrerId)} — ${signataire(identite).prenom}, ${identite.entreprise.nom}`;
      await sendText(toE164(tel), texte, { categorie: "PARTENAIRE", automatique: true, source: "lien de référence après entente" });
      await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId: ent.referrerId, canal: "SMS", sens: "SORTANT", corps: texte } }).catch(ignorerErreur("partenaires/entente"));
    } catch (e) {
      journalApp.error("[entente] texto lien de référence:", (e as Error).message);
    }
  }
  return { ok: true };
}

// ─── Après l'appel ───────────────────────────────────────────────────────────

/** Job « appel terminé? » 30 min après l'appel (un seul en attente par partenaire). */
export async function planifierSuiviApresAppel(referrerId: string, appelAt: Date): Promise<void> {
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_APRES_APPEL, status: "PENDING", payload: { path: ["referrerId"], equals: referrerId } },
    data: { status: "CANCELLED" },
  });
  await (await prismaOrg()).db.scheduledJob.create({ data: { organizationId: await getOrgId(), type: TYPE_JOB_APRES_APPEL, runAt: new Date(appelAt.getTime() + DELAI_APRES_APPEL_MS), status: "PENDING", payload: { referrerId } } });
}

/** Texto à l'admin avec le lien « Envoyer l'entente ». `raison` : après l'appel, ou promise par l'IA. */
export async function proposerEnvoiAMav(referrerId: string, raison: "appel" | "demande"): Promise<boolean> {
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId } });
  if (!r) return false;
  const existe = await (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId, statut: { in: ["ENVOYEE", "SIGNEE"] } }, select: { statut: true } });
  if (existe) return false;
  const qui = `${r.nom}${r.agence ? ` (${r.agence})` : ""}`;
  const { texterAdminSeulement } = await import("@/lib/notify-admin");
  await texterAdminSeulement(
    raison === "appel"
      ? `📞 Ton appel avec ${qui} est passé. Il veut aller de l'avant? ✅ Envoyer l'entente : ${lienEnvoiEntente(referrerId)}`
      : `📄 ${qui} veut signer l'entente. ✅ Envoyer : ${lienEnvoiEntente(referrerId)}`,
  );
  await journal(referrerId, raison === "appel" ? "lien d'envoi texté à l'admin après l'appel" : "lien d'envoi texté à l'admin (demandée par le partenaire)");
  return true;
}

/** Job APRES_APPEL_PARTENAIRE. "reporte" si l'appel a été déplacé plus tard (job replanifié). */
export async function traiterApresAppel(job: { id: string; payload: unknown }, maintenant = new Date()): Promise<"fait" | "reporte" | "rien"> {
  const { referrerId } = job.payload as { referrerId: string };
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id: referrerId }, select: { appelPrevuAt: true } });
  if (!r?.appelPrevuAt) return "rien";
  const du = new Date(r.appelPrevuAt.getTime() + DELAI_APRES_APPEL_MS);
  if (du > maintenant) {
    await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { runAt: du } });
    return "reporte";
  }
  return (await proposerEnvoiAMav(referrerId, "appel")) ? "fait" : "rien";
}
