/**
 * R53 — Demande de prix à un FOURNISSEUR de matériaux (carrières, sablières, centres de pavé et de blocs) :
 * courriel au gabarit OPERATRICE signé par le représentant, liste des matériaux + quantités, lien de réponse public signé.
 * Code PUR (courriel, signature du lien, lecture de la réponse) — testé.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { echapper, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";
import { M, bouton, couleursPrix, enveloppe, paragraphe } from "@/lib/sous-traitants/gabarits-prix";
import { urlApp } from "@/lib/config/url-app";

export interface ArticleDemande { materialId: string; code: string; nom: string; unite: string; quantite?: number | null }

export function signerDemande(id: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`demande-prix-fournisseur:${id}`).digest("hex").slice(0, 24);
}
export function verifierDemande(id: string, sig: string): boolean {
  if (!sig || !process.env.AUTH_SECRET) return false;
  const a = Buffer.from(signerDemande(id)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
const base = () => urlApp();
export const lienReponse = (id: string) => `${base()}/fournisseur/prix/${id}/${signerDemande(id)}`;
export const lienDesabonnementFournisseur = (id: string) => `${lienReponse(id)}/desabonner`;

const nb = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

function tableau(articles: ArticleDemande[]): string {
  const cellule = `padding:8px 10px;border-bottom:1px solid ${M.bordure};font-family:${M.police};font-size:14px;color:${M.encre}`;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 16px;border-collapse:collapse">` +
    `<tr><td style="${cellule};font-weight:700">Matériau</td><td align="right" style="${cellule};font-weight:700">Quantité approx.</td></tr>` +
    articles.map((a) => `<tr><td style="${cellule}">${echapper(a.nom)}</td><td align="right" style="${cellule}">${a.quantite ? `${nb(a.quantite)} ${echapper(a.unite)}` : `prix par ${echapper(a.unite)}`}</td></tr>`).join("") +
    `</table>`
  );
}

/**
 * Courriel de demande de prix. Jamais NOS prix ; un seul appel à l'action (inscrire ses prix en ligne), répondre
 * avec sa propre soumission est aussi accepté. Signé par le représentant (pas la signature des clients : c'est un échange B2B).
 */
export function courrielDemandePrix(o: {
  fournisseur: string; contactNom: string | null; articles: ArticleDemande[]; adresseLivraison: string | null; dateSouhaitee: string | null; message: string | null;
  lien: string; identite: IdentiteExpediteur; lienDesabonnement: string;
}): { sujet: string; html: string; texte: string } {
  const sig = signataire(o.identite);
  const c = couleursPrix(o.identite); // module 13 : couleurs de la marque (Exemple : inchangées)
  const sujet = `Demande de prix de matériaux — ${sig.entreprise}`;
  const intro = `Nous sommes ${sig.entreprise}, entrepreneur en aménagement paysager et en rénovation dans la région de Québec. Nous construisons nos soumissions à partir des prix de nos fournisseurs et j'aimerais avoir les vôtres pour les matériaux ci-dessous.`;
  const livraison = o.adresseLivraison
    ? `Livraison à prévoir : ${o.adresseLivraison}${o.dateSouhaitee ? `, vers le ${o.dateSouhaitee}` : ""}. Pouvez-vous indiquer vos frais de livraison (par voyage ou par tonne) et votre délai?`
    : `Pouvez-vous aussi indiquer vos frais de livraison dans la région de Québec (par voyage ou par tonne) et votre délai habituel?`;
  const corps =
    paragraphe(intro, c) +
    tableau(o.articles) +
    paragraphe(livraison, c) +
    (o.message?.trim() ? paragraphe(o.message.trim(), c) : "") +
    paragraphe("Le plus simple : inscrivez vos prix unitaires dans le formulaire en ligne (2 minutes). Vous pouvez aussi y déposer votre soumission ou votre liste de prix, ou simplement répondre à ce courriel.", c) +
    bouton(o.lien, "Inscrire mes prix", c) +
    `<p style="margin:12px 0 0;font-family:${M.police};font-size:13px;line-height:1.6;color:${M.doux}">Ce sont des achats réguliers pour nos chantiers : un bon prix entrepreneur nous permet de vous donner du volume toute la saison.</p>`;
  const html = enveloppe({ titre: sujet, apercu: `Demande de prix : ${o.articles.slice(0, 3).map((a) => a.nom).join(", ")}${o.articles.length > 3 ? "…" : ""}`, contactNom: o.contactNom, corps, identite: o.identite, lienDesabonnement: o.lienDesabonnement });
  const texte = [intro, ...o.articles.map((a) => `- ${a.nom}${a.quantite ? ` : ${nb(a.quantite)} ${a.unite}` : ` (prix par ${a.unite})`}`), livraison, `Inscrire mes prix : ${o.lien}`, `${sig.nom}, ${sig.entreprise}`].join("\n");
  return { sujet, html, texte };
}

export interface ReponseFournisseur {
  prix: Record<string, { prix: number; note?: string | null }>;
  livraison: { fraisFixe: number | null; fraisParTonne: number | null; capaciteTonnes: number | null; gratuitAuDela: number | null; delaiJours: number | null };
  note: string | null;
  contact: string | null;
}

const nombre = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/\s/g, "").replace(",", ".").replace(/\$$/, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : null;
};

/** Lit le formulaire public : seuls les matériaux de la demande, prix > 0 ; champs vides ignorés. */
export function lireReponse(champs: Record<string, string>, articles: ArticleDemande[]): { ok: true; reponse: ReponseFournisseur } | { ok: false; error: string } {
  const prix: ReponseFournisseur["prix"] = {};
  for (const a of articles) {
    const p = nombre(champs[`prix_${a.materialId}`]);
    if (p !== null && p > 0) prix[a.materialId] = { prix: p, note: (champs[`note_${a.materialId}`] ?? "").trim().slice(0, 200) || null };
  }
  const livraison = {
    fraisFixe: nombre(champs.fraisFixe), fraisParTonne: nombre(champs.fraisParTonne), capaciteTonnes: nombre(champs.capaciteTonnes),
    gratuitAuDela: nombre(champs.gratuitAuDela), delaiJours: nombre(champs.delaiJours) === null ? null : Math.round(nombre(champs.delaiJours)!),
  };
  const note = (champs.note ?? "").trim().slice(0, 2000) || null;
  const contact = (champs.contact ?? "").trim().slice(0, 200) || null;
  if (!Object.keys(prix).length && !note && !champs._fichier) return { ok: false, error: "Inscrivez au moins un prix, une note ou joignez votre soumission." };
  return { ok: true, reponse: { prix, livraison, note, contact } };
}
