/**
 * Courriels de la DEMANDE DE PRIX aux sous-traitants (L'admin, 2026-11-07). Code PUR (testé).
 * Comme pour les partenaires : on commence par ce que LUI y gagne (travail récurrent en
 * sous-traitance, soirée de réseautage, programme de référencement), signé Alex Admin,
 * courriel seulement, un seul appel à l'action (« Donner mes tarifs » ou répondre avec sa liste).
 * Jamais NOS prix. Pied LCAP/CASL (identité, adresse postale, désabonnement).
 */
import { TERRITOIRE_OPERATRICE, type Identite } from "@/lib/organisation/identite";
import { paletteSoumission } from "@/lib/marque/marque";
import { courrielSimple, echapper, estPremiereEtape, logoCourriel, marqueMajuscules, nomAgence, piedLcap, pourRegex, salutation, signataire, type IdentiteExpediteur } from "@/lib/partenaires/gabarits";

export const ETAPES_PRIX = ["j0", "j4", "j10"] as const;
export type EtapePrix = (typeof ETAPES_PRIX)[number];
export const DECALAGES_JOURS_PRIX: Record<EtapePrix, number> = { j0: 0, j4: 4, j10: 10 };

/** « des poseurs de céramique », « des plombiers »… (phrase « nous cherchons … fiables »). */
const METIER_PLURIEL: Record<string, string> = {
  "Céramique / carrelage": "poseurs de céramique",
  Plombier: "plombiers",
  Électricien: "électriciens",
  "Gypse / tirage de joints": "poseurs de gypse et tireurs de joints",
  Plâtrier: "plâtriers",
  Peintre: "peintres",
  Plancher: "poseurs de plancher",
  "Ébéniste / fabricant d'armoires": "ébénistes",
  "Fournisseur d'armoires": "fournisseurs d'armoires",
  Comptoirs: "fabricants de comptoirs",
  "Fournisseur de céramique / plancher": "fournisseurs de céramique et de plancher",
  "Vitres de douche / verre": "spécialistes du verre et des portes de douche",
  "Homme à tout faire": "hommes à tout faire",
  "Installateur d'armoires / meubles": "installateurs d'armoires et de meubles",
  "Menuisier de finition": "menuisiers de finition",
  "Ventilation / chauffage": "spécialistes en ventilation",
  "Portes et fenêtres": "installateurs de portes et fenêtres",
};
export const metierPluriel = (sp: string) => METIER_PLURIEL[sp] ?? "sous-traitants";

/** Fournisseur (matériaux) plutôt qu'exécutant : « des commandes » au lieu de « des chantiers ». */
export const estFournisseur = (sp: string) => /^Fournisseur/.test(sp);

export interface EntreeCourrielPrix {
  etape: EtapePrix;
  specialite: string;
  /** Personne-contact (« Bonjour Julie, » seulement si c'est un vrai prénom + nom). */
  contactNom: string | null;
  entreprise: string;
  lienTarifs: string;
  lienDesabonnement: string;
  identite: IdentiteExpediteur;
}

interface Texte { sujet: string; paragraphes: string[]; }

/**
 * `territoire` : territoire de l'entreprise (lib/organisation/identite : territoireDe) ; défaut = celui de l'opératrice
 * (courriels inchangés) ; null = aucune mention de lieu.
 */
export function gainsSousTraitant(sp: string, marque: string, territoire: string | null = TERRITOIRE_OPERATRICE): string[] {
  const f = estFournisseur(sp);
  const lieu = territoire ? ` à ${territoire}` : "";
  const region = territoire === TERRITOIRE_OPERATRICE ? " de la région de Québec" : territoire ? ` de la région de ${territoire}` : "";
  return [
    f
      ? `✓ Des commandes qui reviennent : nous rénovons des cuisines et des salles de bain toute l'année${lieu}, et nous commandons chez les fournisseurs dont nous avons les prix.`
      : `✓ Du travail récurrent en sous-traitance : des chantiers de cuisine et de salle de bain toute l'année${lieu}, sans que vous ayez à chercher les clients ni à faire de soumission.`,
    f
      ? "✓ Des projets clairs : le client a signé sa soumission et ses choix sont faits avant qu'on passe la commande."
      : "✓ Des chantiers préparés : le client a signé sa soumission et le projet est défini avant qu'on vous appelle. Vous arrivez pour faire votre métier.",
    "✓ Vos prix, une seule fois : vous nous donnez vos tarifs, nous les enregistrons et les utilisons pour bâtir nos soumissions. C'est vous qu'on appelle quand un projet correspond.",
    `✓ Une soirée de réseautage par année : ${marque} réunit ses sous-traitants et ses partenaires${region} (designers, courtiers, inspecteurs, entrepreneurs spécialisés). De bons contacts, qui peuvent aussi vous amener du travail.`,
    "✓ Un revenu de plus avec notre programme de référencement : un de vos clients a une cuisine ou une salle de bain à refaire? Référez-le-nous et recevez une commission sur chaque projet réalisé, prévue dans une entente écrite.",
    "✓ Aucune obligation : pas d'exclusivité, pas de volume minimum, et vous arrêtez quand vous voulez.",
  ];
}

function textes(sp: string, chez: string, i: IdentiteExpediteur): Record<EtapePrix, Texte> {
  const metier = metierPluriel(sp);
  const sig = signataire(i);
  return {
    j0: {
      sujet: estFournisseur(sp) ? `Des commandes régulières de ${sig.entreprise}` : "Du travail régulier en sous-traitance à Québec",
      paragraphes: [
        `Je suis ${sig.nom}, de ${sig.entreprise}, à Québec : nous rénovons des cuisines et des salles de bain, et nous cherchons des ${metier} fiables avec qui travailler régulièrement. Voici ce que nous offrons${chez} :`,
        ...gainsSousTraitant(sp, i.entreprise.signature),
        "Est-ce que c'est quelque chose qui vous intéresse? Répondez simplement à ce courriel, et je vous explique comment on pourrait travailler ensemble.",
      ],
    },
    j4: {
      sujet: "Du travail en sous-traitance pour vous?",
      paragraphes: [
        `Je reviens sur mon message : nous bâtissons notre liste de ${metier} pour nos chantiers de cuisine et de salle de bain à Québec et Lévis, et j'aimerais vous y inscrire${chez}.`,
        "✓ Du travail récurrent : vos prix enregistrés, c'est vous qu'on appelle quand un projet correspond.",
        "✓ Une soirée de réseautage par année avec nos sous-traitants et partenaires de Québec.",
        "✓ Une commission pour chaque client que vous nous référez, si vous le souhaitez.",
        "Si ça vous intéresse, répondez-moi simplement : je vous explique la suite.",
      ],
    },
    j10: {
      sujet: "Dernier message au sujet de la sous-traitance",
      paragraphes: [
        "Je ne veux pas encombrer votre boîte de réception : c'est mon dernier message à ce sujet.",
        `Si un jour vous avez de la place pour des chantiers de cuisine ou de salle de bain à Québec et Lévis, répondez simplement à ce courriel et je vous explique comment on travaille. Sinon, aucun souci, et merci de m'avoir lu!`,
      ],
    },
  };
}

export const M = {
  fond: "#faf8f6", encre: "#1a1718", doux: "#6b6466", rose: "#d04c6c", action: "#b23a58", bordure: "#ece6e2",
  police: "Montserrat, 'Helvetica Neue', Helvetica, Arial, sans-serif",
};

/** Couleurs de la marque de l'expéditeur (module 13 T13.9 ; Exemple : #d04c6c / #b23a58, comme `M`). */
export function couleursPrix(i: IdentiteExpediteur): typeof M {
  const p = paletteSoumission(i.entreprise.marque);
  return { ...M, rose: p.rose, action: p.roseFonce };
}

export function paragraphe(texte: string, c: typeof M = M): string {
  const puce = /^✓\s+([^:]{2,70}?)\s:\s([\s\S]+)$/.exec(texte);
  if (puce) {
    return `<p style="margin:0 0 10px;font-family:${c.police};font-size:15px;line-height:1.6;color:${c.encre}"><span style="color:${c.rose};font-weight:700">✓</span> <strong>${echapper(puce[1])}</strong> : ${echapper(puce[2])}</p>`;
  }
  return `<p style="margin:0 0 16px;font-family:${c.police};font-size:15px;line-height:1.65;color:${c.encre}">${echapper(texte).replace(/\n/g, "<br/>")}</p>`;
}

export function bouton(lien: string, libelle: string, c: typeof M = M): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px"><tr><td align="center" bgcolor="${c.action}" style="border-radius:999px;background:${c.action}">` +
    `<a href="${echapper(lien)}" style="display:inline-block;padding:13px 28px;font-family:${c.police};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px">${echapper(libelle)}</a></td></tr></table>`
  );
}

/** Gabarit OPERATRICE commun (bande, logo, carte, signature l'admin, pied LCAP) des courriels aux sous-traitants. */
export function enveloppe(o: { titre: string; apercu: string; contactNom: string | null; corps: string; identite: IdentiteExpediteur; lienDesabonnement: string }): string {
  const M = couleursPrix(o.identite);
  const sig = signataire(o.identite);
  const logo = logoCourriel(o.identite);
  // Opératrice : logo + « Construction · Rénovation · Terrassement » (inchangé) ; autre organisation : son logo, sinon son nom.
  const imageLogo = logo
    ? `<img src="${echapper(logo)}" width="150" height="150" alt="${echapper(marqueMajuscules(o.identite))}${o.identite.entreprise.marque.operatrice ? " — Construction · Rénovation · Terrassement" : ""}" style="display:block;width:150px;height:150px;border:0" />`
    : `<span style="font-family:${M.police};font-size:22px;font-weight:600;color:${M.encre}">${echapper(sig.entreprise)}</span>`;
  const site = o.identite.entreprise.site ?? "";
  const url = o.identite.entreprise.siteUrl ?? "";
  return (
    `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light" /><title>${echapper(o.titre)}</title></head>` +
    `<body style="margin:0;padding:0;background:${M.fond}">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${echapper(o.apercu)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${M.fond}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">` +
    `<tr><td style="height:6px;line-height:6px;font-size:0;background:${M.rose};border-radius:6px 6px 0 0">&nbsp;</td></tr>` +
    `<tr><td align="center" style="padding:20px 24px 4px"><a href="${echapper(url)}">${imageLogo}</a></td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${M.bordure};border-radius:14px;padding:32px 32px 28px">` +
    paragraphe(salutation(o.contactNom), M) +
    o.corps +
    `<p style="margin:24px 0 0;font-family:${M.police};font-size:15px;line-height:1.6;color:${M.encre}">Au plaisir,<br/><strong>${echapper(sig.nom)}</strong><br/>` +
    `<span style="font-size:13px;color:${M.doux}">${echapper(sig.entreprise)} · ${echapper(o.identite.telephone)}${site ? ` · <a href="${echapper(url)}" style="color:${M.action};text-decoration:none">${echapper(site)}</a>` : ""}</span></p>` +
    `</td></tr><tr><td style="padding:20px 32px 8px;font-family:${M.police}">${piedLcap(o.identite, o.lienDesabonnement)}</td></tr>` +
    `</table></td></tr></table></body></html>`
  );
}

export function courrielPrix(e: EntreeCourrielPrix): { sujet: string; html: string } {
  const agence = nomAgence(e.entreprise, e.contactNom);
  const t = textes(e.specialite, agence ? ` à ${agence}` : "", e.identite)[e.etape];
  // L'admin, 2026-11-07 : 1er contact = l'intérêt, PAS les prix (« c'est agressif »). Les prix sont demandés
  // par l'IA après un « oui » (agent-prix.ts), avec le lien du formulaire et la grille PDF.
  // L'admin, 2026-11-12 : seul le 1er courriel est brandé ; les relances sont des courriels ordinaires.
  const html = estPremiereEtape(e.etape)
    ? enveloppe({ titre: t.sujet, apercu: t.paragraphes[0] ?? t.sujet, contactNom: e.contactNom, corps: t.paragraphes.map((p) => paragraphe(p, couleursPrix(e.identite))).join(""), identite: e.identite, lienDesabonnement: e.lienDesabonnement })
    : courrielSimple({ salut: salutation(e.contactNom), paragraphes: t.paragraphes, telephone: e.identite.telephone, identite: e.identite, pied: { identite: e.identite, lienDesabonnement: e.lienDesabonnement } });
  return { sujet: t.sujet, html };
}

/**
 * Réponse de l'IA au sous-traitant qui nous a écrit : un courriel ORDINAIRE, sans gabarit
 * (L'admin, 2026-11-12 : « quand le client répond, juste une réponse normale, pas brandée »).
 * `demandePrix` : lien « Inscrire mes tarifs en ligne » + mention de la grille PDF jointe.
 * `lienDesabonnement` gardé dans la signature de la fonction (appelants), plus affiché.
 */
export function courrielReponseSt(o: { contactNom: string | null; texte: string; demandePrix: boolean; lienTarifs: string; identite: IdentiteExpediteur; lienDesabonnement: string }): string {
  const paragraphes = o.texte.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const extraHtml = o.demandePrix
    ? `<p>Inscrire mes tarifs en ligne : <a href="${echapper(o.lienTarifs)}">${echapper(o.lienTarifs)}</a></p>` +
      `<p>Vous préférez ne pas remplir en ligne? La grille de tarifs en pièce jointe (PDF) se remplit à la main : renvoyez-la-moi simplement en photo. Votre propre liste de prix fait aussi très bien l'affaire.</p>`
    : "";
  return courrielSimple({ salut: salutation(o.contactNom), paragraphes, telephone: o.identite.telephone, identite: o.identite, extraHtml });
}

/** Réponse (Re:/TR:) à un de nos courriels de demande de prix, même d'une autre adresse. */
export function estReponseACourrielPrix(sujet: string, i: Pick<Identite, "nom">): boolean {
  return /^\s*(re|ré|rép|tr|fw|fwd)\s*:/i.test(sujet) &&
    new RegExp(`Du travail régulier en sous-traitance|Des commandes régulières de ${pourRegex(i.nom)}|Du travail en sous-traitance pour vous\\?|Dernier message au sujet de la sous-traitance`, "i").test(sujet);
}
