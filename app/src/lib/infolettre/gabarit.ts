/**
 * Gabarits HTML de l'infolettre (identité officielle 2026-11-02 : Montserrat, rose #d04c6c / #b23a58). Module PUR :
 * nom, signature, téléphone, site et courriel viennent de l'`Identite` passée par l'appelant.
 * Tables + styles en ligne pour Gmail / Outlook / Apple Mail. Base validée par l'admin le 2026-11-08.
 *
 * 4 mises en page qui alternent d'un numéro à l'autre (L'admin : « plus de diversité ») :
 *   classique : en-tête, avant/après côte à côte, sections à filets, bande sombre finale;
 *   magazine  : grande photo pleine largeur, conseil en liste numérotée, recette sur fond sombre;
 *   cartes    : fond sable, chaque bloc dans sa carte blanche, conseil en grille;
 *   lettre    : ton de lettre personnelle, colonne étroite, photos plus petites, P.-S. recette.
 *
 * Jetons laissés pour l'envoi (remplacés par destinataire dans lib/actions/campagne.ts) :
 *   {salut} (« Bonjour Julie, » ou « Bonjour, »), {lien_desabonnement}, {lien_cta} (partenaire : référer un client, ou « ça m'intéresse »).
 */
import { echapper } from "@/lib/partenaires/gabarits";
import { telephoneFormate, type Identite } from "@/lib/organisation/identite";
import { BRANDKIT_OPERATEUR, cheminFichierMarque, marqueDepuis, paletteInfolettre, type Marque as MarqueOrg } from "@/lib/marque/marque";
import { urlApp } from "@/lib/config/url-app";

export type Edition = "clients" | "referencement" | "soustraitants";
export const EDITIONS: Edition[] = ["clients", "referencement", "soustraitants"];
export const MISES_EN_PAGE = ["classique", "magazine", "cartes", "lettre"] as const;
export type MiseEnPage = (typeof MISES_EN_PAGE)[number];

export interface ContenuInfolettre {
  numero: number;
  envoiAt: string; // ISO
  dateTexte: string; // « 10 novembre 2026 »
  mise?: MiseEnPage;
  clients: { sujet: string; preheader: string; intro: string };
  partenaires: { sujet: string; preheader: string; introReferencement: string; introSousTraitants: string };
  projet: { cle: string; titre: string; texte: string; avant: string | null; apres: string; lien: string };
  conseil: { sujet: string; titre: string; points: { titre: string; texte: string }[] };
  recette: { slug: string; titre: string; texte: string; url: string; image: string };
  referencement: { titre: string; texte: string; avantage: string };
  sousTraitants: { titre: string; texte: string };
  nouvelle: { titre: string; texte: string };
}

/** Libellés et liens de l'entreprise, dérivés une fois de l'identité. */
interface Marque {
  identite: Identite;
  /** Signature en majuscules (« La recette … », « Nouvelles de … »). */
  marque: string;
  /** null : aucun logo déposé (organisation non opératrice) → le nom en texte. */
  logo: string | null;
  soumission: string;
  dispos: string;
}
function marqueDe(identite: Identite): Marque {
  const site = identite.siteUrl ?? "";
  return {
    identite,
    marque: identite.signature.toLocaleUpperCase("fr-CA"),
    // Logo (module 13) : opératrice sans dépôt → celui du site public (inchangé) ; sinon le logo déposé, servi par le CRM.
    logo: identite.marque.logosIntegres ? `${site}/assets/img/logo.png` : urlAbsolue(cheminFichierMarque(identite.marque, "logo")),
    soumission: `${site}/#soumission`,
    dispos: identite.courriel ? `mailto:${identite.courriel}?subject=Disponibilit%C3%A9s` : `${site}/#soumission`,
  };
}
const urlAbsolue = (chemin: string | null) => (chemin ? `${urlApp()}${chemin}` : null);

const NEUTRES = { paper: "#faf8f6", paper2: "#f4efed", ink: "#1a1718", ink2: "#4f4749", ink3: "#685f62", line: "#e4dcdd", night: "#1d191a", nightText: "#e7e0e2" };
/** Palette : neutres + couleurs de la marque (module 13 T13.9 ; Exemple : #d04c6c, #b23a58, #f8edf0, #f294aa, #fc4167). */
const paletteDe = (m: MarqueOrg) => {
  const p = paletteInfolettre(m);
  return { ...NEUTRES, rose: p.rose, deep: p.deep, wash: p.wash, bright: p.bright, vif: p.vif, texteDeep: p.texteSurDeep };
};
// Posée par rendreEdition AVANT le rendu, qui est SYNCHRONE (aucun autre rendu ne peut s'intercaler).
let C = paletteDe(marqueDepuis(BRANDKIT_OPERATEUR, { operatrice: true }));

/** Logo (ou, sans logo, le nom en texte). Rendu identique à avant quand le logo existe. */
const logoHtml = (M: Marque, taille: number, style: string) =>
  M.logo
    ? `<img src="${M.logo}" alt="${echapper(M.marque)}" width="${taille}" height="${taille}" style="${style}">`
    : `<span style="font:600 16px/1.2 ${"Montserrat, 'Helvetica Neue', Helvetica, Arial, sans-serif"};letter-spacing:1px;color:${C.ink}">${echapper(M.identite.nom)}</span>`;
const FONT = "Montserrat, 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Texte de l'IA → HTML sûr (gras **…** permis, rien d'autre). */
const t = (s: string, couleurGras: string = C.ink) => echapper(s).replace(/\*\*(.+?)\*\*/g, `<strong style="color:${couleurGras}">$1</strong>`);

// ─── Briques ─────────────────────────────────────────────────────────────────

const eyebrow = (s: string, couleur: string = C.deep) =>
  `<p style="margin:0 0 8px;font:600 11px/1.4 ${FONT};letter-spacing:2px;text-transform:uppercase;color:${couleur}">${echapper(s)}</p>`;
const titre = (s: string, couleur: string = C.ink, taille = 21) => `<h2 style="margin:0 0 10px;font:600 ${taille}px/1.3 ${FONT};color:${couleur}">${t(s, couleur)}</h2>`;
const para = (s: string, couleur: string = C.ink2, gras: string = C.ink) => `<p style="margin:0 0 12px;font:400 15px/1.65 ${FONT};color:${couleur}">${t(s, gras)}</p>`;
const lien = (s: string, href: string, couleur: string = C.deep) => `<a href="${href}" style="font:600 14px/1.4 ${FONT};color:${couleur};text-decoration:underline">${echapper(s)}</a>`;
const bouton = (s: string, href: string, fond: string = C.deep, texte = C.texteDeep === "#000000" ? "#000000" : "#ffffff") =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 0"><tr><td style="background:${fond};border-radius:3px">` +
  `<a href="${href}" style="display:inline-block;padding:12px 22px;font:600 14px/1 ${FONT};color:${texte};text-decoration:none">${echapper(s)}</a></td></tr></table>`;
const filet = (marge = "22px 0 14px") => `<div style="width:36px;height:2px;background:${C.rose};margin:${marge}"></div>`;
const image = (src: string, alt: string, largeur = 536) =>
  `<img src="${src}" alt="${echapper(alt)}" width="${largeur}" style="display:block;width:100%;max-width:${largeur}px;height:auto;border:0;border-radius:2px">`;
const legende = (s: string, couleur: string = C.ink3) => `<p style="margin:6px 0 0;font:600 10px/1 ${FONT};letter-spacing:1.5px;text-transform:uppercase;color:${couleur}">${s}</p>`;

/** Rangée pleine largeur (fond, bordure du haut optionnelle). */
const rangee = (contenu: string, o: { fond?: string; bordure?: boolean; padding?: string } = {}) =>
  `<tr><td style="${o.fond ? `background:${o.fond};` : ""}padding:${o.padding ?? "28px 32px"};${o.bordure === false ? "" : `border-top:1px solid ${C.line}`}">${contenu}</td></tr>`;

/** Carte blanche (mise « cartes ») : rangée sable avec une carte dedans. */
const carte = (contenu: string, fond = "#ffffff") =>
  `<tr><td style="padding:0 20px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fond};border-radius:6px"><tr><td style="padding:24px 24px">${contenu}</td></tr></table></td></tr>`;

const deuxColonnes = (gauche: string, droite: string, largeurGauche = "50%", espace = 8) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
  `<td class="col" width="${largeurGauche}" valign="top" style="padding:0 ${espace}px 0 0">${gauche}</td>` +
  `<td class="col" valign="top" style="padding:0 0 0 ${espace}px">${droite}</td></tr></table>`;

function photosProjet(p: ContenuInfolettre["projet"], o: { pleine?: boolean; largeur?: number } = {}): string {
  if (!p.avant || o.pleine) return `<div style="margin:0 0 16px">${image(p.apres, p.titre, o.largeur ?? 536)}</div>`;
  return `<div style="margin:0 0 16px">${deuxColonnes(image(p.avant, "Avant", 264) + legende("Avant"), image(p.apres, "Après", 264) + legende("Après"), "50%", 4)}</div>`;
}

function entete(M: Marque, c: ContenuInfolettre, intro: string, o: { fond?: string; texte?: string; logoBlanc?: boolean } = {}): string {
  const coul = o.texte ?? C.ink2;
  return (
    `<tr><td style="padding:32px 32px 24px;${o.fond ? `background:${o.fond};` : ""}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    `<td valign="middle">${logoHtml(M, 64, `display:block;border:0;${o.logoBlanc ? "background:#faf8f6;border-radius:4px;" : ""}`)}</td>` +
    `<td valign="middle" align="right" style="font:600 11px/1.5 ${FONT};letter-spacing:2px;text-transform:uppercase;color:${o.fond ? C.nightText : C.ink3}">` +
    `Infolettre nº ${c.numero}<br><span style="color:${o.fond ? C.bright : C.deep}">${echapper(c.dateTexte)}</span></td></tr></table>` +
    filet() +
    `<p style="margin:0;font:400 15px/1.6 ${FONT};color:${coul}">{salut} ${t(intro, o.fond ? "#ffffff" : C.ink)}</p></td></tr>`
  );
}

function pied(M: Marque, raison: string, adresse: string, signature = "Bonne semaine!"): string {
  const id = M.identite;
  const lienSite = id.siteUrl ? `<a href="${id.siteUrl}" style="color:${C.deep}">${echapper(id.site ?? "")}</a>` : "";
  const coordonnees = [echapper(id.nom), echapper(telephoneFormate(id.telephone, " ")), lienSite].filter(Boolean).join(" · ");
  return (
    `<tr><td style="padding:24px 32px 32px;font:400 12px/1.6 ${FONT};color:${C.ink3}">` +
    `${signature}<br><strong style="color:${C.ink}">${echapper(id.signature)}</strong><br>` +
    `${coordonnees}<br><br>` +
    `${echapper(raison)} ${echapper(id.nomEtRaison)}${adresse ? `, ${echapper(adresse)}` : ""}${id.courriel ? ` · ${echapper(id.courriel)}` : ""}.<br>` +
    `<a href="{lien_desabonnement}" style="color:${C.ink3}">Se désabonner de l'infolettre</a></td></tr>`
  );
}

function enveloppe(titreDoc: string, preheader: string, lignes: string[], o: { fond?: string; largeur?: number } = {}): string {
  const fond = o.fond ?? C.paper2;
  const largeur = o.largeur ?? 600;
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${echapper(titreDoc)}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600&display=swap" rel="stylesheet">
<style>@media (max-width:620px){.col{display:block!important;width:100%!important;padding:0 0 12px!important}}</style>
</head><body style="margin:0;padding:0;background:${fond}">
<div style="display:none;max-height:0;overflow:hidden">${echapper(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fond}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="${largeur}" cellpadding="0" cellspacing="0" style="width:100%;max-width:${largeur}px;background:${o.fond === C.paper2 ? C.paper2 : C.paper}">
${lignes.join("\n")}
</table></td></tr></table></body></html>`;
}

// ─── Blocs de contenu (communs aux mises en page) ───────────────────────────

const RAISONS: Record<Edition, string> = {
  clients: "Vous recevez ce courriel parce que vous avez fait affaire avec",
  referencement: "Vous recevez ce courriel parce que vous êtes partenaire de référencement de",
  soustraitants: "Vous recevez ce courriel parce que vous travaillez avec",
};

const introDe = (c: ContenuInfolettre, e: Edition) =>
  e === "clients" ? c.clients.intro : e === "referencement" ? c.partenaires.introReferencement : c.partenaires.introSousTraitants;

function blocPartenaire(M: Marque, c: ContenuInfolettre, e: Edition, couleurs: { texte?: string; gras?: string; eyebrow?: string; titre?: string } = {}): string {
  const tx = couleurs.texte ?? C.ink2;
  const gr = couleurs.gras ?? C.ink;
  if (e === "referencement") {
    return (
      eyebrow("Pour vos clients", couleurs.eyebrow) + titre(c.referencement.titre, couleurs.titre) + para(c.referencement.texte, tx, gr) + para(c.referencement.avantage, tx, gr) + bouton("Référer un client", "{lien_cta}")
    );
  }
  return eyebrow("Chantiers à venir", couleurs.eyebrow) + titre(c.sousTraitants.titre, couleurs.titre) + para(c.sousTraitants.texte, tx, gr) + bouton("Donner mes disponibilités", M.dispos);
}

// ─── Mises en page ───────────────────────────────────────────────────────────

function classique(M: Marque, c: ContenuInfolettre, e: Edition, adresse: string): string[] {
  const p = c.projet;
  const projet = rangee(eyebrow("Projet de la semaine") + titre(p.titre) + photosProjet(p) + para(p.texte) + lien("Voir d'autres réalisations", p.lien));
  if (e === "clients") {
    return [
      entete(M, c, c.clients.intro),
      projet,
      rangee(eyebrow("Conseil de saison") + titre(c.conseil.titre) + c.conseil.points.map((x) => para(`**${x.titre}** ${x.texte}`)).join("")),
      rangee(
        deuxColonnes(image(c.recette.image, c.recette.titre, 230), eyebrow(`La recette ${M.marque}`) + titre(c.recette.titre) + para(c.recette.texte) + lien("Voir la recette", c.recette.url), "44%"),
        { fond: C.wash },
      ),
      rangee(
        eyebrow("Un projet en tête?", C.bright) +
          para("Répondez simplement à ce courriel, on vous revient dans les 24 h. Vous connaissez quelqu'un qui rénove? Transférez-lui ce courriel.", C.nightText) +
          bouton("Demander une soumission", M.soumission),
        { fond: C.night, bordure: false, padding: "32px" },
      ),
      pied(M, RAISONS[e], adresse),
    ];
  }
  return [
    entete(M, c, introDe(c, e)),
    projet,
    rangee(blocPartenaire(M, c, e), { fond: C.wash }),
    rangee(eyebrow(`Nouvelles de ${M.marque}`) + titre(c.nouvelle.titre) + para(c.nouvelle.texte)),
    pied(M, RAISONS[e], adresse),
  ];
}

function magazine(M: Marque, c: ContenuInfolettre, e: Edition, adresse: string): string[] {
  const p = c.projet;
  // Grande photo d'abord, l'avant en vignette dessous.
  const une =
    `<tr><td style="padding:0">${image(p.apres, p.titre, 600).replace("border-radius:2px", "border-radius:0")}</td></tr>` +
    rangee(
      eyebrow("Projet de la semaine") +
        titre(p.titre, C.ink, 26) +
        (p.avant ? deuxColonnes(image(p.avant, "Avant", 160) + legende("Avant"), para(p.texte), "34%", 10) : para(p.texte)) +
        `<div style="margin-top:8px">${lien("Voir d'autres réalisations", p.lien)}</div>`,
      { bordure: false },
    );
  const numero = (i: number) => `<span style="display:inline-block;min-width:28px;font:600 22px/1 ${FONT};color:${C.rose}">${String(i + 1).padStart(2, "0")}</span>`;
  if (e === "clients") {
    return [
      entete(M, c, c.clients.intro),
      une,
      rangee(
        eyebrow("Conseil de saison") +
          titre(c.conseil.titre) +
          c.conseil.points
            .map((x, i) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px"><tr><td valign="top" width="40">${numero(i)}</td><td valign="top">${para(`**${x.titre}** ${x.texte}`)}</td></tr></table>`)
            .join(""),
      ),
      rangee(
        deuxColonnes(
          eyebrow(`La recette ${M.marque}`, C.bright) + titre(c.recette.titre, "#ffffff") + para(c.recette.texte, C.nightText, "#ffffff") + lien("Voir la recette", c.recette.url, C.bright),
          image(c.recette.image, c.recette.titre, 230),
          "56%",
          10,
        ),
        { fond: C.night, bordure: false, padding: "32px" },
      ),
      rangee(
        titre("Un projet en tête?") + para("Répondez simplement à ce courriel, on vous revient dans les 24 h. Vous connaissez quelqu'un qui rénove? Transférez-lui ce courriel.") + bouton("Demander une soumission", M.soumission),
        { fond: C.wash, bordure: false },
      ),
      pied(M, RAISONS[e], adresse),
    ];
  }
  return [
    entete(M, c, introDe(c, e)),
    une,
    rangee(blocPartenaire(M, c, e, { texte: C.nightText, gras: "#ffffff", eyebrow: C.bright, titre: "#ffffff" }), { fond: C.night, bordure: false, padding: "32px" }),
    rangee(eyebrow(`Nouvelles de ${M.marque}`) + titre(c.nouvelle.titre) + para(c.nouvelle.texte), { bordure: false }),
    pied(M, RAISONS[e], adresse),
  ];
}

function cartes(M: Marque, c: ContenuInfolettre, e: Edition, adresse: string): string[] {
  const p = c.projet;
  const tete =
    `<tr><td style="padding:28px 28px 20px" align="center">${logoHtml(M, 56, "display:block;border:0;margin:0 auto")}` +
    `<p style="margin:14px 0 0;font:600 11px/1.5 ${FONT};letter-spacing:2px;text-transform:uppercase;color:${C.ink3}">Infolettre nº ${c.numero} · <span style="color:${C.deep}">${echapper(c.dateTexte)}</span></p></td></tr>` +
    carte(`<p style="margin:0;font:400 16px/1.6 ${FONT};color:${C.ink2}">{salut} ${t(introDe(c, e))}</p>`);
  const projet = carte(eyebrow("Projet de la semaine") + titre(p.titre) + photosProjet(p) + para(p.texte) + lien("Voir d'autres réalisations", p.lien));
  const piedCarte = (r: string) => pied(M, r, adresse, "À la semaine prochaine!");
  if (e === "clients") {
    const pts = c.conseil.points;
    const moitie = Math.ceil(pts.length / 2);
    const colonne = (xs: typeof pts) => xs.map((x) => `<div style="margin:0 0 14px">${filet("0 0 8px")}${para(`**${x.titre}** ${x.texte}`)}</div>`).join("");
    return [
      tete,
      projet,
      carte(eyebrow("Conseil de saison") + titre(c.conseil.titre) + deuxColonnes(colonne(pts.slice(0, moitie)), colonne(pts.slice(moitie)), "50%", 10)),
      carte(image(c.recette.image, c.recette.titre, 492) + `<div style="height:16px"></div>` + eyebrow(`La recette ${M.marque}`) + titre(c.recette.titre) + para(c.recette.texte) + bouton("Voir la recette", c.recette.url), C.wash),
      carte(titre("Un projet en tête?") + para("Répondez simplement à ce courriel, on vous revient dans les 24 h.") + bouton("Demander une soumission", M.soumission)),
      piedCarte(RAISONS[e]),
    ];
  }
  return [tete, projet, carte(blocPartenaire(M, c, e), C.wash), carte(eyebrow(`Nouvelles de ${M.marque}`) + titre(c.nouvelle.titre) + para(c.nouvelle.texte)), piedCarte(RAISONS[e])];
}

function lettre(M: Marque, c: ContenuInfolettre, e: Edition, adresse: string): string[] {
  const p = c.projet;
  const corps = (s: string) => `<p style="margin:0 0 16px;font:400 16px/1.75 ${FONT};color:${C.ink2}">${t(s)}</p>`;
  const inter = (s: string) => `<p style="margin:28px 0 10px;font:600 17px/1.4 ${FONT};color:${C.ink}">${t(s)}</p>`;
  const tete =
    `<tr><td style="padding:36px 40px 8px">${logoHtml(M, 48, "display:block;border:0")}` +
    `<p style="margin:18px 0 0;font:400 13px/1.5 ${FONT};color:${C.ink3}">Québec, le ${echapper(c.dateTexte)} · nº ${c.numero}</p>${filet("18px 0 22px")}` +
    `<p style="margin:0 0 16px;font:400 16px/1.75 ${FONT};color:${C.ink2}">{salut}</p>${corps(introDe(c, e))}`;
  const projet = inter(p.titre) + `<div style="margin:0 0 12px">${image(p.apres, p.titre, 460)}</div>` + corps(p.texte);
  const fin = (avant: string, ps = "") =>
    `${avant}<p style="margin:28px 0 0;font:400 16px/1.75 ${FONT};color:${C.ink2}">Au plaisir,<br><strong style="color:${C.ink}">${echapper(M.identite.signature)}</strong></p>${ps}</td></tr>`;
  if (e === "clients") {
    return [
      tete +
        projet +
        inter(c.conseil.titre) +
        c.conseil.points.map((x) => corps(`**${x.titre}** ${x.texte}`)).join("") +
        corps("Un projet en tête? Répondez simplement à ce courriel, on vous revient dans les 24 h.") +
        fin(
          bouton("Demander une soumission", M.soumission),
          `<p style="margin:28px 0 0;padding:16px 0 0;border-top:1px solid ${C.line};font:400 15px/1.7 ${FONT};color:${C.ink2}"><strong style="color:${C.deep}">P.-S.</strong> ${t(c.recette.texte)} ` +
            `<a href="${c.recette.url}" style="color:${C.deep};font-weight:600">${echapper(c.recette.titre)}</a></p>`,
        ),
      pied(M, RAISONS[e], adresse, ""),
    ];
  }
  return [tete + projet + inter(e === "referencement" ? c.referencement.titre : c.sousTraitants.titre) + (e === "referencement" ? corps(c.referencement.texte) + corps(c.referencement.avantage) + bouton("Référer un client", "{lien_cta}") : corps(c.sousTraitants.texte) + bouton("Donner mes disponibilités", M.dispos)) + inter(c.nouvelle.titre) + fin(corps(c.nouvelle.texte)), pied(M, RAISONS[e], adresse, "")];
}

const MISES: Record<MiseEnPage, (M: Marque, c: ContenuInfolettre, e: Edition, adresse: string) => string[]> = { classique, magazine, cartes, lettre };

/** Sujet de l'édition. */
export function sujetEdition(c: ContenuInfolettre, e: Edition): string {
  return e === "clients" ? c.clients.sujet : c.partenaires.sujet;
}

export function rendreEdition(identite: Identite, c: ContenuInfolettre, e: Edition, adresse: string, mise?: MiseEnPage): string {
  C = paletteDe(identite.marque);
  const M = marqueDe(identite);
  const m = mise ?? c.mise ?? "classique";
  const preheader = e === "clients" ? c.clients.preheader : c.partenaires.preheader;
  const titreDoc = e === "clients" ? `Infolettre ${M.marque} nº ${c.numero}` : `Infolettre ${M.marque} partenaires nº ${c.numero}`;
  return enveloppe(titreDoc, preheader, MISES[m](M, c, e, adresse), { fond: m === "cartes" ? C.paper2 : undefined, largeur: m === "lettre" ? 560 : 600 });
}
