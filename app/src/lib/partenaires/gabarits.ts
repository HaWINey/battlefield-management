/**
 * Courriels du suivi automatique des partenaires (designers, courtiers…).
 * Code PUR (aucun accès base/réseau) : testé dans gabarits.test.ts.
 *
 * Règles de la maison : JAMAIS de prix, signé « Alex Admin » (demande de l'admin,
 * 2026-11-03 : ces courriels partenaires viennent de lui, pas de « Exemple »), un seul appel à l'action
 * (répondre au courriel ou au texto : plus de bouton « Ça m'intéresse » depuis le 2026-11-10). Pied LCAP/CASL : identité, coordonnées,
 * adresse postale, raison de l'envoi et lien de désabonnement qui fonctionne.
 * Identité de l'entreprise (nom, signataire, site, RBQ…) : `IdentiteExpediteur.entreprise` (étape 0 T0.3).
 */
import type { Identite } from "@/lib/organisation/identite";
import { cheminFichierMarque, paletteSoumission } from "@/lib/marque/marque";
import { urlApp } from "@/lib/config/url-app";

export const ETAPES_PARTENAIRE = ["j0", "j3", "j7", "j14"] as const;
export type EtapePartenaire = (typeof ETAPES_PARTENAIRE)[number];

export type FamillePartenaire = "designer" | "courtier" | "hypothecaire" | "assurance" | "demolition" | "autre";

export function famillePartenaire(type: string | null | undefined): FamillePartenaire {
  const t = (type ?? "").toLowerCase();
  if (/design|décor|decor|aménagement intérieur|amenagement interieur/.test(t)) return "designer";
  // Avant « courtier » : « Courtier hypothécaire », « Courtier en assurance », « Agent d'assurance ».
  if (/hypoth|financement/.test(t)) return "hypothecaire";
  if (/assur|sinistre/.test(t)) return "assurance";
  if (/démol|demol|désamiant|desamiant|décontamin|decontamin/.test(t)) return "demolition";
  if (/courtier|immobili|agent/.test(t)) return "courtier";
  return "autre";
}

/**
 * « Bonjour Julie, » seulement si le nom ressemble à un vrai prénom + nom.
 * Les fiches importées ont parfois la partie locale du courriel (« jtremblay ») :
 * dans ce cas, « Bonjour, » tout court.
 */
export function salutation(nom: string | null | undefined): string {
  const mots = (nom ?? "").trim().split(/\s+/);
  const prenom = mots[0] ?? "";
  if (mots.length >= 2 && /^\p{Lu}\p{Ll}+(?:[-'’]\p{Lu}?\p{Ll}+)*$/u.test(prenom)) return `Bonjour ${prenom},`;
  return "Bonjour,";
}

/**
 * Fiche importée de Google Places = une ENTREPRISE (« Studio Lumière Design »),
 * pas une personne : pas de « Bonjour Studio, » ; le nom sert d'agence.
 */
export function destinataire(r: { nom: string; agence: string | null; googlePlaceId: string | null }): {
  nom: string;
  agence: string | null;
} {
  return r.googlePlaceId ? { nom: "", agence: r.nom } : { nom: r.nom, agence: r.agence };
}

/** Signataire des courriels partenaires et sous-traitants : le représentant de l'entreprise (repli : son nom). */
export function signataire(i: IdentiteExpediteur): { nom: string; prenom: string; entreprise: string } {
  const nom = i.entreprise.representant?.trim() || i.entreprise.nom;
  return { nom, prenom: nom.split(/\s+/)[0] ?? nom, entreprise: i.entreprise.nom };
}

/** Nom d'expéditeur affiché dans la boîte de réception : « Prénom Nom | Entreprise ». */
export function nomExpediteur(i: IdentiteExpediteur): string {
  const s = signataire(i);
  return `${s.nom} | ${s.entreprise}`;
}

/** « BC ASSUR » → « BC Assur » : seuls les mots TOUT EN MAJUSCULES de 4 lettres et plus. */
function adoucirMajuscules(s: string): string {
  return s.replace(/[\p{L}]+(?:-[\p{L}]+)*/gu, (m) =>
    m.replace(/-/g, "").length >= 4 && m === m.toUpperCase() && m !== m.toLowerCase()
      ? m.split("-").map((x) => x[0] + x.slice(1).toLowerCase()).join("-")
      : m,
  );
}

/**
 * Nom d'entreprise présentable dans une phrase (« Votre travail chez … ») :
 * coupe les descriptifs Google (« X | Agence autorisée Intact », « X - Courtier à
 * Québec »), retire « inc. », « ltée », « (Les) », adoucit les MAJUSCULES.
 * null si c'est un domaine (« courtiers.exemple.ca ») ou le propre nom de la personne
 * (travailleur autonome : pas de « chez Martine Essai »).
 */
export function nomAgence(agence: string | null | undefined, nom?: string | null): string | null {
  let a = (agence ?? "").trim();
  if (!a) return null;
  a = a.split(/\s+[|–—-]\s+|\s*\|\s*/)[0].trim();
  for (let i = 0; i < 3; i++) {
    a = a
      .replace(/\s*\((les?|la)\)$/i, "")
      .replace(/[,\s]+(inc|ltée|ltee|ltd|enr|s\.?e\.?n\.?c)\.?$/i, "")
      .trim();
  }
  if (!a || /^[\w.-]+\.(ca|com|net|org|quebec)$/i.test(a)) return null;
  const n = (nom ?? "").trim().toLowerCase();
  if (n.includes(" ") && a.toLowerCase().startsWith(n)) return null;
  return adoucirMajuscules(a);
}

export function echapper(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface IdentiteExpediteur {
  /** « Nom commercial — raison sociale » (pied LCAP). */
  raisonSociale: string;
  rbq: string;
  telephone: string;
  courriel: string;
  adressePostale: string;
  /** Numéro où le partenaire peut répondre par texto (Twilio), affiché « 581 555-0199 ». */
  texto?: string;
  /** Identité complète de l'entreprise (nom, représentant, site, licence…). */
  entreprise: Identite;
}

/** Identité de l'expéditeur depuis les paramètres de l'entreprise (PUR). */
export function expediteurDepuis(i: Identite, o: { adressePostale: string; courriel?: string | null; texto?: string }): IdentiteExpediteur {
  const tel = (i.telephone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return {
    raisonSociale: i.raisonSociale && i.raisonSociale !== i.nom ? `${i.nom} — ${i.raisonSociale}` : i.nom,
    rbq: i.rbq ?? "",
    telephone: tel.length === 10 ? `${tel.slice(0, 3)}-${tel.slice(3, 6)}-${tel.slice(6)}` : (i.telephone ?? ""),
    courriel: o.courriel ?? i.courriel ?? "",
    adressePostale: o.adressePostale,
    ...(o.texto ? { texto: o.texto } : {}),
    entreprise: i,
  };
}

/** « Toitures Exemple (1234-5678 Québec inc., licence RBQ 1234-5678-01) » : présentation de l'entreprise (consignes IA). */
export function presentationEntreprise(i: Identite): string {
  const details = [i.raisonSociale && i.raisonSociale !== i.nom ? i.raisonSociale : null, i.licenceRbq ? `licence RBQ ${i.licenceRbq}` : null].filter(Boolean);
  return details.length ? `${i.nom} (${details.join(", ")})` : i.nom;
}

/** Site sans protocole (« exemple.ca ») et son URL ; vides si l'entreprise n'a pas de site. */
const siteDe = (i: IdentiteExpediteur) => ({ site: i.entreprise.site ?? "", url: i.entreprise.siteUrl ?? "" });

/**
 * Logo des courriels brandés : opératrice sans logo déposé → celui de son site public (inchangé) ; sinon le logo
 * déposé (module 13, servi par le CRM) ; aucun → null.
 */
export const logoCourriel = (i: IdentiteExpediteur): string | null => {
  const m = i.entreprise.marque;
  if (m.logosIntegres) return `${siteDe(i).url}/assets/img/logo.png`;
  const chemin = cheminFichierMarque(m, "logo");
  return chemin ? `${urlApp()}${chemin}` : null;
};

/** « OPERATRICE » : la marque en majuscules (texte de remplacement du logo). */
export const marqueMajuscules = (i: IdentiteExpediteur) => i.entreprise.signature.toLocaleUpperCase("fr-CA");

/** Échappement pour une expression régulière. */
export const pourRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** « +15815550199 » → « 581 555-0199 ». */
export function numeroLisible(n: string | null | undefined): string {
  const d = (n ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}` : (n ?? "").trim();
}

export interface EntreeCourriel {
  etape: EtapePartenaire;
  nom: string;
  type: string | null;
  agence: string | null;
  lienInteret: string;
  lienDesabonnement: string;
  identite: IdentiteExpediteur;
}

export interface CourrielPartenaire {
  sujet: string;
  html: string;
}

interface Texte {
  sujet: string;
  paragraphes: string[];
}

/**
 * Les messages commencent par ce que le PARTENAIRE et son client y gagnent, pas par ce que
 * Exemple demande (réécrits le 2026-11-05 après le conseil d'un expert en sinistre : « commence
 * toujours par ce qui est bon pour l'autre »; « je ne peux pas référer quelqu'un que je ne
 * connais pas »). Faits seulement (RBQ, 2 jours ouvrables, visite, soumission signée en ligne,
 * partenaire tenu au courant, entente écrite sans volume minimum). Jamais de prix ni de taux.
 * Commission : jamais promise aux inspecteurs ni aux experts en sinistre (ententes sans commission).
 */
export function avecCommission(type: string | null | undefined): boolean {
  return !/sinistre|inspect/i.test(type ?? "");
}

/** Accroche : la situation de SON client, en une phrase. */
const BENEFICE: Record<FamillePartenaire, string> = {
  designer: "Vos plans méritent un chantier à la hauteur : quand un de vos clients est prêt à réaliser sa cuisine ou sa salle de bain, il lui faut un entrepreneur qui respecte votre travail.",
  courtier: "Une cuisine ou une salle de bain à refaire peut faire hésiter un acheteur ou ralentir une vente : votre client a besoin de savoir vite à quoi s'attendre.",
  hypothecaire: "Pour un achat-rénovation ou un refinancement, votre client a besoin d'une soumission claire et détaillée pour monter son dossier, et vite.",
  assurance: "Après un dégât d'eau ou un autre sinistre, votre client a besoin d'un entrepreneur fiable, rapidement, et d'une soumission claire pour son dossier.",
  demolition: "Vous démolissez, nous reconstruisons : quand votre client libère sa cuisine ou sa salle de bain, il lui faut ensuite quelqu'un de fiable pour la refaire.",
  autre: "Quand un de vos clients a une cuisine ou une salle de bain à refaire, il vous demande souvent qui appeler : autant avoir un nom fiable à lui donner.",
};

/**
 * Le bénéfice propre au métier, avec le POURQUOI (demande de l'admin, 2026-11-05 : « plus de détails
 * pourquoi c'est un bénéfice pour de vrai »). Faits tirés des ententes seulement.
 */
const GAIN_METIER: Record<FamillePartenaire, string> = {
  designer:
    "✓ Vos plans réalisés comme vous les avez conçus : nous suivons vos plans et vos choix de finis, et nous vous signalons par écrit tout écart avec le chantier avant de commander les matériaux. Pas de surprise qui retombe sur vous, et un projet fini dont vous êtes fier. Les photos sont publiées avec votre nom (avec l'accord du client) : une vitrine de plus pour votre travail.",
  courtier:
    "✓ Des transactions qui avancent : un acheteur qui hésite devant une cuisine ou une salle de bain à refaire peut savoir rapidement à quoi s'attendre, avec une soumission claire, avant ou après l'achat. Un client rassuré décide plus vite.",
  hypothecaire:
    "✓ Des dossiers qui se montent plus vite : pour un achat-rénovation ou un refinancement, votre client reçoit rapidement une soumission écrite et détaillée, la pièce qui manque souvent au dossier.",
  assurance:
    "✓ Un client épaulé au pire moment : après un sinistre, il a quelqu'un de fiable qui le rappelle vite et lui remet une soumission détaillée qu'il transmet lui-même à son assureur. Nous ne gonflons jamais une soumission : rien qui puisse vous mettre mal à l'aise.",
  demolition:
    "✓ Un client qui n'a pas à chercher : vous lui donnez le nom de l'entrepreneur pour la suite, il repart content de vous, et vous pensez à nous quand vous démolissez une cuisine ou une salle de bain.",
  autre:
    "✓ Un service de plus pour vos clients : quand ils vous demandent qui appeler pour leur cuisine ou leur salle de bain, vous avez un nom fiable à leur donner.",
};

/** Ce que le client satisfait rapporte AU PARTENAIRE (fidélité, bouche-à-oreille). */
const CLIENT_SATISFAIT: Record<FamillePartenaire, string> = {
  designer: "c'est vous qu'il rappelle pour sa prochaine pièce, et vous qu'il recommande à ses proches.",
  courtier: "c'est vous qu'il rappelle pour sa prochaine transaction, et vous qu'il recommande à ses proches.",
  hypothecaire: "c'est vous qu'il rappelle pour son prochain financement, et vous qu'il recommande à ses proches.",
  assurance: "c'est vers vous qu'il se tourne de nouveau, et vous qu'il recommande à ses proches.",
  demolition: "c'est vous qu'il recommande pour le prochain chantier.",
  autre: "c'est vous qu'il rappelle, et vous qu'il recommande à ses proches.",
};

const sujetJ0 = (famille: FamillePartenaire, marque: string): string => ({
  designer: "Vos plans réalisés comme vous les avez conçus",
  courtier: `Ce que ${marque} peut apporter à vos clients (et à vous)`,
  hypothecaire: "Des soumissions rapides pour vos dossiers d'achat-rénovation",
  assurance: "Un entrepreneur fiable pour vos clients après un sinistre",
  demolition: "Vous démolissez, nous reconstruisons",
  autre: `Ce que ${marque} peut apporter à vos clients (et à vous)`,
})[famille];

/** Soirée annuelle de réseautage des partenaires (proposée par l'admin le 2026-11-05). */
const reseautage = (marque: string) =>
  `✓ Un réseau qui travaille pour vous : ${marque} lance une soirée de réseautage annuelle avec ses partenaires de référencement de la région de Québec (courtiers immobiliers et hypothécaires, designers, inspecteurs, assureurs). Des professionnels qui servent les mêmes clients que vous, et qui peuvent à leur tour vous référer les leurs.`;

/** Liste « ce que ça vous apporte » (✓ … : …), sans chiffre de commission. */
function gains(famille: FamillePartenaire, commission: boolean, i: IdentiteExpediteur): string[] {
  const marque = i.entreprise.signature;
  const rbq = i.entreprise.licenceRbq ? `entreprise licenciée RBQ (${i.entreprise.licenceRbq})` : "entreprise licenciée";
  return [
    GAIN_METIER[famille],
    `✓ Des clients satisfaits qui s'en souviennent : nous appelons votre client dans les 2 jours ouvrables, visitons sur place, lui remettons une soumission détaillée qu'il signe en ligne, et gardons un chantier propre et suivi. Un client bien servi se souvient de qui lui a donné le bon nom : ${CLIENT_SATISFAIT[famille]}`,
    reseautage(marque),
    commission
      ? "✓ Une commission sur chaque projet réalisé : un revenu de plus pour une recommandation que vous auriez peut-être faite de toute façon, versé dans les 30 jours après le paiement final du client et prévu dans une entente écrite."
      : "✓ Rien à gérer : pas de paperasse ni de suivi de votre côté, simplement un entrepreneur fiable à recommander.",
    "✓ Zéro travail, et toujours au courant : un formulaire en ligne d'une minute, votre client signe son accord en ligne, puis vous recevez des nouvelles à chaque étape (contacté, soumission, contrat, travaux payés). Vous ne courez après personne.",
    `✓ Votre réputation protégée : ${rbq}, contrat écrit avec le client, et ${marque} répond seule de ses travaux et de sa garantie. Vous recommandez sans prendre de risque.`,
    "✓ Aucune obligation : pas d'exclusivité, pas de volume minimum, et vous arrêtez quand vous voulez.",
  ];
}

function textes(famille: FamillePartenaire, agence: string | null, commission: boolean, i: IdentiteExpediteur): Record<EtapePartenaire, Texte> {
  const chez = agence ? ` chez ${agence}` : "";
  const sig = signataire(i);
  const marque = i.entreprise.signature;
  return {
    j0: {
      sujet: sujetJ0(famille, marque),
      paragraphes: [
        BENEFICE[famille],
        `Je suis ${sig.nom}, de ${sig.entreprise}, à Québec : rénovation de cuisines et de salles de bain, et terrassement. Voici ce que ça vous apporte de nous recommander à vos clients${chez} :`,
        ...gains(famille, commission, i),
        "Je comprends qu'on ne recommande pas quelqu'un qu'on ne connaît pas. Le plus simple : on se parle 15 minutes, et vous nous jugerez sur un premier client.",
      ],
    },
    j3: {
      sujet: agence ? `Pour vos clients chez ${agence} qui rénovent` : "Pour vos clients qui rénovent",
      paragraphes: [
        `Je reviens sur mon message en bref : si un de vos clients${chez} a un projet de cuisine ou de salle de bain, voici ce que vous y gagnez en nous le recommandant.`,
        GAIN_METIER[famille],
        commission
          ? "✓ Une commission sur chaque projet réalisé, versée dans les 30 jours après le paiement final."
          : `✓ Votre réputation protégée : entreprise licenciée RBQ, contrat écrit avec le client, et ${marque} répond seule de ses travaux.`,
        `✓ Des clients satisfaits : rappelés en 2 jours ouvrables, bien servis, et ${CLIENT_SATISFAIT[famille]}`,
        "✓ Un réseau : une soirée de réseautage par année avec nos partenaires de Québec, qui peuvent aussi vous référer des clients.",
        "✓ Zéro travail : un formulaire d'une minute, et nous vous tenons au courant à chaque étape.",
        "Ça vaudrait 10 minutes au téléphone?",
      ],
    },
    j7: {
      sujet: "Comment ça fonctionnerait concrètement",
      paragraphes: [
        agence
          ? `Concrètement, pour vos clients${chez}, voici comment ça se passerait :`
          : "Concrètement, voici comment ça se passerait pour vos clients :",
        "1) vous inscrivez votre client dans un formulaire en ligne d'une minute, et il signe son accord en ligne; 2) nous l'appelons dans les 2 jours ouvrables et visitons sur place; 3) il reçoit une soumission détaillée qu'il signe en ligne; 4) vous recevez des nouvelles à chaque étape.",
        commission
          ? "Et pour vous : une commission sur chaque projet réalisé, versée dans les 30 jours après le paiement final, prévue dans une entente écrite simple. Aucune exclusivité, aucun volume minimum, et vous arrêtez quand vous voulez."
          : "Le tout encadré par une entente écrite simple : aucune exclusivité, aucun volume minimum, et vous arrêtez quand vous voulez.",
        "Vous serez aussi invité à notre soirée annuelle de réseautage avec nos partenaires de référencement : une belle occasion de rencontrer des professionnels de Québec qui servent les mêmes clients que vous.",
      ],
    },
    j14: {
      sujet: "Dernier message de ma part",
      paragraphes: [
        "Je ne veux pas encombrer votre boîte de réception : c'est mon dernier message à ce sujet.",
        `Si un jour un de vos clients${chez} a besoin d'un entrepreneur fiable pour sa cuisine ou sa salle de bain${commission ? ", l'offre tient toujours : une commission sur chaque projet réalisé, zéro travail pour vous, et une place à notre soirée annuelle de réseautage" : ", l'offre tient toujours, avec une place à notre soirée annuelle de réseautage"}. Vous n'avez qu'à répondre à ce courriel. Sinon, aucun souci, et merci de m'avoir lu!`,
      ],
    },
  };
}

/** Identité visuelle OPERATRICE (site public, 2026-11-02) : fond crème, rose = décor, #b23a58 = bouton/liens. Couleurs : module 13 T13.8. */
const MARQUE = {
  fond: "#faf8f6",
  encre: "#1a1718",
  doux: "#6b6466",
  rose: "#d04c6c",
  roseAction: "#b23a58",
  bordure: "#ece6e2",
  police: "Montserrat, 'Helvetica Neue', Helvetica, Arial, sans-serif",
};

/**
 * Invitation à répondre, en texte courant. Le bouton « Ça m'intéresse » a été retiré (L'admin, 2026-11-10 :
 * « enlève le clic, jase avec eux ») : on veut une vraie réponse, pas un clic. La page publique du
 * bouton (lienInteret) reste en ligne pour les courriels déjà envoyés.
 */
function invitationReponse(texto?: string): string {
  return `<p style="margin:20px 0 8px;font-family:${MARQUE.police};font-size:15px;line-height:1.65;color:${MARQUE.encre}">${
    texto
      ? `Une question, ou envie d'en jaser? Répondez simplement à ce courriel, ou par texto au ${echapper(numeroLisible(texto))} : je vois les deux.`
      : "Une question, ou envie d'en jaser? Répondez simplement à ce courriel."
  }</p>`;
}

export function piedLcap(identite: IdentiteExpediteur, lienDesabonnement: string): string {
  const ligneIdentite = [
    identite.raisonSociale,
    identite.rbq,
    identite.adressePostale,
    identite.telephone,
    identite.courriel,
  ]
    .filter(Boolean)
    .map(echapper)
    .join(" · ");
  return (
    `<p style="margin:0 0 8px;font-size:11px;line-height:1.6;color:${MARQUE.doux}">${ligneIdentite}</p>` +
    `<p style="margin:0;font-size:11px;line-height:1.6;color:${MARQUE.doux}">Nous vous écrivons parce que vos coordonnées professionnelles sont publiées publiquement et que ce message concerne votre activité professionnelle. ` +
    `Pour ne plus recevoir de courriels de notre part : <a href="${echapper(lienDesabonnement)}" style="color:${paletteSoumission(identite.entreprise.marque).roseFonce}">se désabonner</a>.</p>`
  );
}

/**
 * Courriel ORDINAIRE (L'admin, 2026-11-12 : « le premier courriel est brandé mais les autres ne devraient
 * pas l'être ; quand le client répond, juste une réponse normale ») : pas de logo, de bande, de carte
 * ni de couleurs, comme un courriel écrit à la main dans Gmail. Sert aux RELANCES (avec `pied` :
 * une ligne LCAP discrète, identité + désabonnement) et aux RÉPONSES de l'IA (sans pied).
 * `paragraphes` : texte brut (échappé ici) ; `extraHtml` : HTML déjà sûr ajouté après.
 */
export function courrielSimple(o: {
  /** « Bonjour Julie, » : voir `salutation()`. */
  salut: string;
  paragraphes: string[];
  telephone: string;
  /** Signataire et site de la signature. */
  identite: IdentiteExpediteur;
  extraHtml?: string;
  pied?: { identite: IdentiteExpediteur; lienDesabonnement: string };
}): string {
  const sig = signataire(o.identite);
  const { site, url } = siteDe(o.identite);
  const p = (t: string) => `<p>${echapper(t.trim()).replace(/\n/g, "<br/>")}</p>`;
  const pied = o.pied
    ? `<p style="font-size:11px;color:#888888">${[o.pied.identite.raisonSociale, o.pied.identite.rbq, o.pied.identite.adressePostale]
        .filter(Boolean)
        .map(echapper)
        .join(" · ")}. Pour ne plus recevoir de courriels de notre part : <a href="${echapper(o.pied.lienDesabonnement)}">se désabonner</a>.</p>`
    : "";
  return (
    `<div dir="ltr">` +
    p(o.salut) +
    o.paragraphes.filter((t) => t.trim()).map(p).join("") +
    (o.extraHtml ?? "") +
    `<p>${echapper(sig.nom)}<br/>${echapper(sig.entreprise)} · ${echapper(o.telephone)}${site ? ` · <a href="${echapper(url)}">${echapper(site)}</a>` : ""}</p>` +
    pied +
    `</div>`
  );
}

/** Seule la 1re étape d'une séquence porte le gabarit OPERATRICE ; les relances sont des courriels ordinaires. */
export function estPremiereEtape(etape: string): boolean {
  return etape === "j0";
}

export function courrielPartenaire(e: EntreeCourriel): CourrielPartenaire {
  const t = textes(famillePartenaire(e.type), nomAgence(e.agence, e.nom), avecCommission(e.type), e.identite)[e.etape];
  const sig = signataire(e.identite);
  const { site, url } = siteDe(e.identite);
  if (!estPremiereEtape(e.etape)) {
    const invitation = e.identite.texto
      ? `Une question, ou envie d'en jaser? Répondez simplement à ce courriel, ou par texto au ${numeroLisible(e.identite.texto)} : je vois les deux.`
      : "Une question, ou envie d'en jaser? Répondez simplement à ce courriel.";
    return {
      sujet: t.sujet,
      html: courrielSimple({ salut: salutation(e.nom), paragraphes: [...t.paragraphes, invitation], telephone: e.identite.telephone, identite: e.identite, pied: { identite: e.identite, lienDesabonnement: e.lienDesabonnement } }),
    };
  }
  const p = (texte: string) => {
    // « ✓ Titre : détail » → puce : coche rose, titre en gras, espacement serré.
    const puce = /^✓\s+([^:]{2,60}?)\s:\s([\s\S]+)$/.exec(texte);
    if (puce) {
      return `<p style="margin:0 0 10px;padding-left:2px;font-family:${MARQUE.police};font-size:15px;line-height:1.6;color:${MARQUE.encre}"><span style="color:${MARQUE.rose};font-weight:700">✓</span> <strong>${echapper(puce[1])}</strong> : ${echapper(puce[2])}</p>`;
    }
    return `<p style="margin:0 0 16px;font-family:${MARQUE.police};font-size:15px;line-height:1.65;color:${MARQUE.encre}">${echapper(texte)}</p>`;
  };
  const corps =
    `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />` +
    `<meta name="color-scheme" content="light" /><title>${echapper(t.sujet)}</title></head>` +
    `<body style="margin:0;padding:0;background:${MARQUE.fond}">` +
    // Aperçu (texte gris dans la boîte de réception), caché dans le message.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${echapper(t.paragraphes[0] ?? t.sujet)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${MARQUE.fond}" style="background:${MARQUE.fond}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">` +
    // Bande rose + logo
    `<tr><td style="height:6px;line-height:6px;font-size:0;background:${MARQUE.rose};border-radius:6px 6px 0 0">&nbsp;</td></tr>` +
    `<tr><td align="center" bgcolor="${MARQUE.fond}" style="padding:20px 24px 4px">` +
    `<a href="${echapper(url)}" style="text-decoration:none"><img src="${echapper(logoCourriel(e.identite) ?? "")}" width="150" height="150" alt="${echapper(marqueMajuscules(e.identite))} — Construction · Rénovation · Terrassement" style="display:block;width:150px;height:150px;border:0;font-family:${MARQUE.police};font-size:22px;letter-spacing:6px;color:${MARQUE.encre}" /></a>` +
    `</td></tr>` +
    // Carte
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${MARQUE.bordure};border-radius:14px;padding:32px 32px 28px">` +
    p(salutation(e.nom)) +
    t.paragraphes.map(p).join("") +
    invitationReponse(e.identite.texto) +
    `<p style="margin:24px 0 0;font-family:${MARQUE.police};font-size:15px;line-height:1.6;color:${MARQUE.encre}">Au plaisir,<br/><strong>${echapper(sig.nom)}</strong><br/>` +
    `<span style="font-size:13px;color:${MARQUE.doux}">${echapper(sig.entreprise)} · ${echapper(e.identite.telephone)}${site ? ` · <a href="${echapper(url)}" style="color:${MARQUE.roseAction};text-decoration:none">${echapper(site)}</a>` : ""}</span></p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px"><tr><td style="width:48px;height:2px;line-height:2px;font-size:0;background:${MARQUE.rose}">&nbsp;</td></tr></table>` +
    `</td></tr>` +
    // Pied LCAP
    `<tr><td style="padding:20px 32px 8px;font-family:${MARQUE.police}">` +
    piedLcap(e.identite, e.lienDesabonnement) +
    `</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { sujet: t.sujet, html: corps };
}

/** Étapes accompagnées d'un texto (en plus du courriel) : présentation et J+7 seulement. */
export const ETAPES_TEXTO: readonly EtapePartenaire[] = ["j0", "j7"];

/**
 * Texto envoyé avec le courriel (un seul segment de texte autant que possible).
 * Jamais de prix ; identité + façon de se désabonner (LCAP).
 */
export function textoPartenaire(e: { etape: EtapePartenaire; nom: string; agence: string | null; type?: string | null; identite: IdentiteExpediteur }): string | null {
  if (!ETAPES_TEXTO.includes(e.etape)) return null;
  const sig = signataire(e.identite);
  const bonjour = salutation(e.nom).replace(/,$/, "");
  const agence = nomAgence(e.agence, e.nom);
  const chez = agence ? ` chez ${agence}` : "";
  const commission = avecCommission(e.type);
  const apport = commission
    ? "une commission sur chaque projet réalisé, des clients satisfaits qui reviennent vers vous, zéro travail (un formulaire d'une minute) et une soirée de réseautage annuelle avec nos partenaires"
    : "des clients satisfaits qui reviennent vers vous, zéro travail (un formulaire d'une minute) et une soirée de réseautage annuelle avec nos partenaires";
  if (e.etape === "j0") {
    return (
      `${bonjour}, ici ${sig.nom} de ${sig.entreprise} (rénovation, Québec). ` +
      `Recommander ${e.identite.entreprise.signature} à vos clients${chez} qui refont leur cuisine ou leur salle de bain, c'est pour vous : ${apport}. ` +
      `Détails dans mon courriel; répondez ici si ça vous intéresse. STOP pour ne plus recevoir de textos.`
    );
  }
  return (
    `${bonjour}, ${sig.prenom} de ${sig.entreprise} ici. Pour vos clients${chez} qui rénovent leur cuisine ou leur salle de bain : ${apport}. ` +
    `On en jase 5 minutes? Répondez ici. STOP pour ne plus recevoir de textos.`
  );
}

/**
 * Corps utile d'une réponse par courriel : retire la citation de notre message
 * (« Le … a écrit : », lignes « > … », « -----Original Message----- »).
 */
export function sansCitation(corps: string): string {
  const lignes = corps.replace(/\r/g, "").split("\n");
  const garde: string[] = [];
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    if (/^\s*>/.test(l)) break;
    // « On …, X <adresse> wrote: » que Gmail coupe parfois sur deux lignes.
    const avecSuivante = `${l} ${lignes[i + 1] ?? ""}`;
    if (/^\s*(le|on)\s.+(a écrit|wrote)\s*:?\s*$/i.test(l) || /^\s*(le|on)\s.+(a écrit|wrote)\s*:?\s*$/i.test(avecSuivante)) break;
    if (/^\s*-{2,}\s*(original message|message d'origine|message original)/i.test(l)) break;
    if (/^\s*(de|from)\s*:\s.+@/i.test(l)) break;
    garde.push(l);
  }
  return garde.join("\n").replace(/\n{3,}/g, "\n\n").trim() || corps.trim();
}

/** Sujet d'une réponse à un de NOS courriels partenaires (même d'une autre adresse). */
export function estReponseACourrielPartenaire(sujet: string, i: Pick<Identite, "nom" | "signature">): boolean {
  const nom = pourRegex(i.nom);
  const marque = pourRegex(i.signature);
  return /^\s*(re|ré|rép|tr|fw|fwd)\s*:/i.test(sujet) &&
    new RegExp(`Référez-nous vos projets|partenariat avec ${nom}|et ${nom}|Comment ça fonctionnerait concrètement|Dernier message de ma part|Un entrepreneur qui respecte vos plans|Un entrepreneur fiable|Une soumission rapide pour vos dossiers|Des soumissions rapides pour vos dossiers|Vos plans réalisés comme|Ce que ${marque} peut apporter|Vous démolissez, nous reconstruisons|Pour vos clients (chez .+ )?qui rénovent`, "i").test(sujet);
}
