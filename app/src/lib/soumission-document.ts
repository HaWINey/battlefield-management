/**
 * Contenu du document de soumission (PDF ET DOCX), calculé UNE fois ici, puis dessiné
 * par lib/pdf/soumission-pdf.tsx et lib/soumission-docx.ts. Les deux fichiers disent donc
 * exactement la même chose. Module neutre et pur (testé dans soumission-document.test.ts).
 *
 * Ne lit QUE le brouillon client (options, forfait, listes visibles) : jamais l'estimation
 * interne (coûts, multiplicateur), jamais les fiches de mesures.
 */
import { garantieDuBrouillon, mentionGarantie, phraseGarantie } from "@/lib/soumission-garantie";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { GABARITS, LIBELLE_TYPE_SOUMISSION, ligneInclusions, type TypeSoumissionValeur } from "@/lib/soumission-types";
import { choixDuBrouillon, economieForfait, forfaitValide, motOption, taxesSur, totauxDevis } from "@/lib/soumission-choix";
import { plageDuBrouillon, rabaisDuBrouillon, reglesDuBrouillon } from "@/lib/soumissions/montants";
import { LIBELLE_RABAIS_ENSEMBLE } from "@/lib/soumissions/contenu-pdf";
import type { Identite } from "@/lib/organisation/identite";
import { ligneBandeau, pourquoiChoisir, telephoneSoumission } from "@/lib/soumission-identite";
import { signataireSoumission } from "@/lib/organisation/voix";
import { momentsVersements, montantsVersements, phraseVersements, versementsDe } from "@/lib/soumission-versements";
import { avisAffichable, noteTexte, type AvisGoogle } from "@/lib/avis-google-format";

/** « 23 826,65 $ » (espaces insécables : le montant ne se coupe jamais en fin de ligne). */
export function argent(n: number): string {
  const s = Math.abs(n)
    .toFixed(2)
    .replace(".", ",")
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${n < 0 ? "−" : ""}${s} $`;
}

/**
 * Texte compatible avec la police Poppins : elle n'a ni émojis, ni ☐/☑/⚠, ni flèches.
 * Un caractère absent sortirait en carré vide dans le PDF.
 */
export function pourPolice(s: string): string {
  return s
    .replace(/[  ]/g, " ")
    .replace(/\s*[→⇒➜]\s*/g, " – ")
    .replace(/[☐-☒✓✔⚠️]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export function dateLongue(d: Date): string {
  const j = d.getDate();
  return `${j === 1 ? "1er" : j} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
}

/** « 30 jours » + date d'émission → « 4 décembre 2026 » ; autre texte → tel quel. */
export function valideJusquau(validite: string, emission: Date): string {
  const m = /^\s*(\d{1,3})\s*jours?\s*$/i.exec(validite);
  if (!m) return validite;
  const fin = new Date(emission);
  fin.setDate(fin.getDate() + Number(m[1]));
  return dateLongue(fin);
}

const NOMBRES = ["", "un", "deux", "trois", "quatre", "cinq", "six"];
const enLettres = (n: number) => NOMBRES[n] ?? String(n);

/** « Environ 1,5 jour de chantier », « Environ 10 jours de chantier ». */
export const dureeTexte = (j: number | null | undefined) =>
  j && j > 0 ? `Environ ${String(Math.round(j * 100) / 100).replace(".", ",")} jour${j >= 2 ? "s" : ""} de chantier` : null;

export interface ColonneEncadre {
  etiquette: string;
  /** Option mise en avant (« Notre recommandation »). */
  recommande: boolean;
  forfait: boolean;
  prix: string;
  /** Forfait : « Économie de 1 174,67 $ » (en rose foncé) */
  economie: string | null;
  /** Suite en gris : « par rapport aux deux projets… » ou la durée */
  ligne: string | null;
}

export interface GroupePuces {
  sousTitre: string | null;
  puces: string[];
}

export interface ProjetDocument {
  titre: string;
  recommande: boolean;
  description: string;
  groupes: GroupePuces[];
  /** « Déroulement et durée » : phases dans l'ordre, avec leurs jours ; `duree` : « Durée des travaux : 4 jours ». */
  deroulement: { phase: string; quand: string }[];
  duree: string | null;
  /** « Matériaux utilisés » (noms seulement). */
  materiaux: string[];
  /** Options au choix (gammes) : « Mêmes travaux et même déroulement que l'option 1… » à la place de la répétition. */
  rappel: string | null;
  prixLibelle: string;
  prix: string;
}

export interface RangeeChoix {
  libelle: string;
  ht: string;
  tps: string;
  tvq: string;
  ttc: string;
  accent: boolean;
  recommande: boolean;
}

export interface ModeleSoumission {
  /** Nom commercial (auteur du fichier) et marque courte en minuscules (bandeau du DOCX). */
  entreprise: { nom: string; marque: string };
  bandeau: string;
  titre: string;
  numero: string | null;
  /** Résumé du projet, affiché sous le titre quand il est trop long pour servir de titre. */
  resume: string | null;
  client: string;
  adresse: string | null;
  date: string;
  valideJusquau: string;
  /** « Bonjour Inès, merci pour votre confiance… » (sous l'en-tête). */
  accueil: string;
  /** encadré : `garanti` = « Prix garanti jusqu'au … » ; `atouts` = petites mentions (garantie, licence). */
  encadre: { colonnes: ColonneEncadre[]; bas: string; garanti: string; atouts: string[] };
  projets: ProjetDocument[];
  /** « Vos choix de matériaux » (planches de matériaux) : un groupe par pièce, puces « Comptoir : quartz blanc ». */
  choixMateriaux: { titre: string; puces: string[] }[];
  /** Ligne grise des inclusions (rénovation) */
  inclusionsEnLigne: string | null;
  /** Section « Inclusions » à puces (extérieur) */
  inclusions: string[];
  aNoter: string[];
  forfait: { titre: string; texte: string } | null;
  choix: { titre: string; rangees: RangeeChoix[]; note: string };
  echeancier: string[];
  hypotheses: string[];
  exclusions: { intro: string | null; puces: string[]; fin: string | null };
  garantie: string | null;
  /**
   * « Pourquoi choisir … » ; `avis` = note Google RÉELLE mise en vedette (« 5,0 », « Noté 5 étoiles sur 5 sur Google »,
   * « 5 avis vérifiés ») + lien pour vérifier ; null sans note réelle ou sous 4,0.
   */
  pourquoi: { titre: string; intro: string; points: string[]; avis: { note: string; titre: string; sousTitre: string; lien: string } | null };
  /**
   * « Prochaine étape » (remplace l'ancienne « Acceptation ») : placée juste après le tableau des prix. Le client lit
   * le document SUR la page de signature : ni lien ni code QR, il signe sous le document.
   */
  signer: { titre: string; texte: string; etapes: { titre: string; texte: string }[]; contact: string | null };
  /** « Exemple Construction — 1234-5678 Québec inc. · RBQ … · Entrepreneur licencié et assuré » */
  mentionLegale: string;
  pied: string;
}

/** Étapes → groupes : une ligne « ## Démolition » ouvre un sous-titre ; sinon « Travaux inclus ». */
export function groupesDepuisEtapes(etapes: string[]): GroupePuces[] {
  const groupes: GroupePuces[] = [];
  for (const brut of etapes) {
    const e = pourPolice(brut);
    if (!e) continue;
    const st = /^#{1,3}\s*(.+)$/.exec(e);
    if (st) {
      groupes.push({ sousTitre: st[1].replace(/\s*:\s*$/, ""), puces: [] });
      continue;
    }
    if (!groupes.length) groupes.push({ sousTitre: "Travaux inclus", puces: [] });
    groupes[groupes.length - 1].puces.push(e.replace(/^[-•*]\s*/, ""));
  }
  return groupes.filter((g) => g.puces.length);
}

/** Prénom pour l'accueil : 1er mot d'un nom de personne (« Inès Essai » → « Inès ») ; entreprise ou vide → null. */
export function prenomClient(nom: string | null | undefined): string | null {
  const n = pourPolice(nom ?? "");
  if (!n || /\d|\b(inc|ltée|ltee|enr|senc|cie|corp|construction|immobili|gestion|groupe|condo|syndicat)\b/i.test(n)) return null;
  const mots = n.split(/\s+/);
  if (mots.length < 2 || mots.length > 4) return null;
  const p = mots[0].replace(/[^\p{L}'-]/gu, "");
  return p.length >= 2 ? p.charAt(0).toLocaleUpperCase("fr-CA") + p.slice(1) : null;
}

export const PHRASE_TRAVAUX_SUPPLEMENTAIRES =
  "Les travaux supplémentaires découverts en cours de chantier sont présentés au client et approuvés par écrit avant d'être faits.";

export const PHRASE_GARANTIE =
  "Les travaux décrits sont couverts par une garantie de 2 ans sur la main-d'œuvre (défauts d'installation), à compter de la fin des travaux.";

export function modeleSoumission(
  d: SoumissionDraft,
  opts: {
    identite: Identite;
    type: TypeSoumissionValeur;
    durees?: (number | null)[];
    emission: Date;
    numero?: string | null;
    /** Note Google réelle (lib/avis-google.ts) ; absente ou trop basse → rien d'affiché. */
    avis?: AvisGoogle | null;
  },
): ModeleSoumission {
  const id = opts.identite;
  const g = GABARITS[opts.type];
  const durees = opts.durees ?? [];
  const f = forfaitValide(d);
  const mot = motOption(d);
  const plusieurs = d.options.length > 1;
  const exclusives = !f && d.structure === "EXCLUSIVES";
  const totaux = totauxDevis(d);
  // Plan 24 : options qui ne s'additionnent pas toutes (une disposition au choix, une base + ajouts) → plus de total
  // « Toutes les options » : « Selon vos choix · à partir de » (ou le total exact s'il n'y a qu'une configuration).
  const plage = plusieurs && !f && !exclusives ? plageDuBrouillon(d as never) : null;
  const aLaCarte = !plage || reglesDuBrouillon(d as never).options.every((o) => o.role === "AJOUT");
  const libellePlage = plage?.exact ? "Total" : "Selon vos choix · à partir de";
  // Plan 25 : rabais « si on fait tout dans le même chantier » (toutes les parties retenues, peu importe les ajouts).
  const rabais = !f && plusieurs ? rabaisDuBrouillon(d as never) : null;
  const partiesHt = rabais ? d.options.filter((o) => rabais.parties.includes(o.numero)).reduce((t, o) => t + o.ht, 0) : 0;
  const nbParties = rabais ? enLettres(rabais.parties.length) : "";
  const debut = pourPolice(d.debutProbable?.trim() || "à convenir à la signature");
  const nbForfait = f ? enLettres(f.options.length) : "";
  const choixDoc = choixDuBrouillon(d);
  const versements = versementsDe(d);
  const moments = momentsVersements(versements.length);
  // Option mise de l'avant : SEULEMENT celle choisie avant de générer (jamais automatique, jamais avec un forfait).
  const numeroRecommande =
    !f && plusieurs && d.recommandee != null && d.options.some((o) => o.numero === d.recommandee) ? d.recommandee : null;
  const estRecommandee = (n: number) => numeroRecommande === n;

  // ── Encadré « Votre projet en bref » ────────────────────────────────────────
  const colonnes: ColonneEncadre[] = [];
  if (f) {
    colonnes.push({
      etiquette: `FORFAIT · ${pourPolice(f.titre)}`,
      recommande: false,
      forfait: true,
      prix: argent(taxesSur(f.ht).ttc),
      economie: `Économie de ${argent(economieForfait(d) ?? 0)}`,
      ligne: `par rapport aux ${nbForfait} projets faits séparément`,
    });
  }
  d.options.forEach((o, i) => {
    colonnes.push({
      etiquette: !plusieurs ? "Montant total" : f ? `${mot} ${o.numero} seul · ${pourPolice(o.titre)}` : `Option ${o.numero} · ${pourPolice(o.titre)}`,
      recommande: estRecommandee(o.numero),
      forfait: false,
      prix: argent(taxesSur(o.ht).ttc),
      economie: null,
      ligne: dureeTexte(durees[i]),
    });
  });
  if (rabais) colonnes.push({ etiquette: `Les ${nbParties} ensemble`, recommande: false, forfait: true, prix: argent(taxesSur(partiesHt - rabais.ht).ttc), economie: `Économie de ${argent(taxesSur(rabais.ht).ttc)}`, ligne: "si on fait tout dans le même chantier" });
  else if (!f && plusieurs && !exclusives) {
    colonnes.push(aLaCarte
      ? { etiquette: "Toutes les options", recommande: false, forfait: false, prix: argent(totaux.ttc), economie: null, ligne: null }
      : { etiquette: plage!.exact ? "Total" : "Selon vos choix", recommande: false, forfait: false, prix: plage!.exact ? argent(plage!.min.ttc) : `à partir de ${argent(plage!.min.ttc)}`, economie: null, ligne: null });
  }
  const paiement = !plusieurs || f
    ? `Paiement : ${phraseVersements(versements, totaux.ttc, argent)}${f ? " (forfait)" : ""}.`
    : `Paiement : ${phraseVersements(versements)}, calculé sur le choix retenu.`;
  const bas = `${paiement} Début probable : ${debut}.`;
  const valide = pourPolice(valideJusquau(d.validite, opts.emission));
  const atouts = [
    mentionGarantie(garantieDuBrouillon(d)),
    id.licenceRbq ? `Entrepreneur licencié RBQ ${id.licenceRbq}` : null,
  ].filter((x): x is string => !!x);

  // ── Projets ─────────────────────────────────────────────────────────────────
  // Options au choix (3 gammes) : les travaux et le déroulement identiques à ceux de la première option ne sont pas répétés.
  const premiere = d.options[0];
  const commeLaPremiere = (o: (typeof d.options)[number], i: number) =>
    exclusives && i > 0 && !!premiere && JSON.stringify([o.etapes ?? [], o.deroulement ?? []]) === JSON.stringify([premiere.etapes ?? [], premiere.deroulement ?? []]) && (o.etapes ?? []).length > 0;
  const projets: ProjetDocument[] = d.options.map((o, i) => ({
    titre: plusieurs ? `${mot} ${o.numero} · ${pourPolice(o.titre)}` : pourPolice(o.titre),
    recommande: estRecommandee(o.numero),
    description: pourPolice(o.description ?? ""),
    groupes: commeLaPremiere(o, i) ? [] : groupesDepuisEtapes(o.etapes ?? []),
    deroulement: commeLaPremiere(o, i) ? [] : (o.deroulement ?? []).map((p) => ({ phase: pourPolice(p.phase), quand: pourPolice(p.quand) })).filter((p) => p.phase),
    duree: (o.deroulement ?? []).length ? dureeTexte(durees[i]) : null,
    rappel: commeLaPremiere(o, i) ? `Mêmes travaux et même déroulement que l'option ${premiere.numero} : seuls les matériaux changent.` : null,
    materiaux: (o.materiaux ?? []).map(pourPolice).filter(Boolean),
    prixLibelle: !plusieurs ? "Prix des travaux" : f ? `Prix du projet ${o.numero} fait seul` : `Prix de l'option ${o.numero}`,
    prix: argent(o.ht),
  }));

  // ── Choix offerts ───────────────────────────────────────────────────────────
  const rangee = (libelle: string, ht: number, accent: boolean, recommande = false): RangeeChoix => {
    const t = taxesSur(ht);
    return { libelle: pourPolice(libelle), ht: argent(t.ht), tps: argent(t.tps), tvq: argent(t.tvq), ttc: argent(t.ttc), accent: accent || recommande, recommande };
  };
  const numeroDuChoix = (libelle: string) => Number(/^Option (\d+)/.exec(libelle)?.[1] ?? NaN);
  const rangees: RangeeChoix[] = plusieurs
    ? choixDoc.map((c) => {
        const libelle = c.libelle.replace(/^Option (\d+) seul · /, "Option $1 · ");
        return rangee(libelle, c.montants.ht, c.forfait, estRecommandee(numeroDuChoix(libelle)));
      })
    : [rangee(d.options[0]?.titre ?? "Travaux", d.options[0]?.ht ?? 0, true)];
  if (rabais) {
    rangees.push(rangee(`Les ${nbParties} parties prises séparément`, partiesHt, false));
    rangees.push(rangee(LIBELLE_RABAIS_ENSEMBLE, -rabais.ht, false));
    rangees.push(rangee(`Les ${nbParties} ensemble`, partiesHt - rabais.ht, true));
  } else if (!f && plusieurs && !exclusives) rangees.push(aLaCarte ? rangee("Toutes les options", totaux.ht, true) : rangee(libellePlage, plage!.min.ht, true));
  // Acompte de chaque choix, en dollars (options au choix) : le client voit tout de suite ce qu'il paie à la signature.
  const acomptesParChoix = plusieurs && !f
    ? ` Versement à la signature : ${choixDoc.map((c) => `${(/^Option (\d+)/.exec(c.libelle)?.[0] ?? pourPolice(c.libelle)).replace(" ", "\u00a0")}\u00a0: ${argent(montantsVersements(c.montants.ttc, versements)[0])}`).join(" · ")}.`
    : "";
  const noteChoix = f
    ? `Paiement : ${phraseVersements(versements)}, calculé sur le choix retenu. Le prix du forfait s'applique si les ${nbForfait} projets sont faits dans un même chantier.`
    : !plusieurs
      ? `Paiement : ${phraseVersements(versements, totaux.ttc, argent)}.`
      : `Paiement : ${phraseVersements(versements)}, calculé sur ${exclusives ? "l'option retenue" : "les options retenues"}.${acomptesParChoix}`;

  // ── Forfait ─────────────────────────────────────────────────────────────────
  const interieur = opts.type === "RENOVATION_INTERIEURE";
  const forfait = f
    ? {
        titre: `${pourPolice(f.titre)} en forfait`,
        texte: pourPolice(f.texte?.trim() || "") ||
          `En faisant les ${nbForfait} projets ensemble, nous organisons un seul chantier : une seule mobilisation de l'équipe, ` +
            (interieur ? "une seule protection des pièces et une seule disposition des débris." : "une seule livraison de la machinerie et des matériaux, un seul nettoyage du site.") +
            ` Cette économie vous est remise : le forfait coûte ${argent(economieForfait(d) ?? 0)} de moins, taxes incluses, que les ${nbForfait} projets faits séparément.`,
      }
    : null;

  // ── À noter ─────────────────────────────────────────────────────────────────
  const aNoter = [
    exclusives ? "Vous retenez une seule des options : chacune constitue un projet complet." : null,
    d.reglesCombinaison ? pourPolice(d.reglesCombinaison) : null,
    ...(d.notes ?? []).map(pourPolice),
  ].filter((x): x is string => !!x);

  const client = pourPolice(d.client.nom || "") || "________________";

  // ── Accueil et signature en ligne ───────────────────────────────────────────
  const prenom = prenomClient(d.client.nom);
  const accueil =
    `${prenom ? `Bonjour ${prenom},` : "Bonjour,"} merci pour votre confiance. Voici notre proposition : les travaux, leur déroulement, ` +
    `les matériaux et le prix sont écrits noir sur blanc. Le prix est garanti jusqu'au ${valide}.`;
  const choisir = f || plusieurs ? "choisissez votre option et signez" : "signez";
  const nomContact = pourPolice(signataireSoumission(id)?.replace(/, pour .*$/, "") ?? "") || null;
  const suite = versements.slice(1).map((p, i) => `${p}\u00a0% ${moments[i + 1]}`);
  const signer = {
    titre: "Prochaine étape : signez en ligne",
    texte: `Pour accepter, ${choisir} directement sous ce document, sur la page de votre soumission : deux minutes, aucun compte à créer.`,
    etapes: [
      { titre: "Vous signez", texte: `Sous ce document, ${choisir}. Vous recevez aussitôt votre copie signée.` },
      { titre: "Votre date est réservée", texte: `Dès la réception du versement de ${versements[0]}\u00a0%, nous réservons votre date de début au calendrier.` },
      { titre: "Les travaux commencent", texte: `Nous réalisons les travaux tels que décrits. La suite se paie ainsi : ${suite.length > 1 ? `${suite.slice(0, -1).join(", ")} et ${suite[suite.length - 1]}` : suite[0]}.` },
    ],
    // Même personne que le signataire de la soumission (Exemple : Jean Exemple ; autre : son représentant).
    contact: nomContact
      ? `Des questions ? ${nomContact}${telephoneSoumission(id) ? ` · ${telephoneSoumission(id)}` : ""}`
      : telephoneSoumission(id)
        ? `Des questions ? Appelez-nous au ${telephoneSoumission(id)}`
        : null,
  };
  const avis = avisAffichable(opts.avis)
    ? {
        note: noteTexte(opts.avis.note),
        titre: opts.avis.note >= 4.95 ? "Noté 5 étoiles sur 5 sur Google" : `Noté ${noteTexte(opts.avis.note)} étoiles sur 5 sur Google`,
        sousTitre: `${opts.avis.nombre} avis vérifiés · voyez-les vous-même :`,
        lien: opts.avis.lien,
      }
    : null;
  const dateStr = dateLongue(opts.emission);
  const exclusions = (d.exclusions ?? []).map(pourPolice).filter(Boolean);
  const projetCourt = pourPolice(d.projet || "");

  return {
    entreprise: { nom: id.nom, marque: id.signature.toLocaleLowerCase("fr-CA") },
    bandeau: ligneBandeau(id),
    titre: projetCourt && projetCourt.length <= 60 ? projetCourt : g.titre,
    numero: opts.numero ?? null,
    resume: projetCourt.length > 60 ? projetCourt : null,
    client,
    adresse: d.client.adresse ? pourPolice(d.client.adresse) : null,
    date: dateStr,
    valideJusquau: valide,
    accueil,
    encadre: { colonnes, bas, garanti: `Prix garanti jusqu'au ${valide}`, atouts },
    projets,
    choixMateriaux: (d.choixMateriaux ?? [])
      .map((g) => ({ titre: pourPolice(g.titre), puces: g.lignes.map((l) => pourPolice(`${l.libelle} : ${l.description}`)).filter(Boolean) }))
      .filter((g) => g.puces.length > 0),
    inclusionsEnLigne: g.inclusionsEnLigne ? (ligneInclusions(d.inclusions) ? pourPolice(ligneInclusions(d.inclusions) as string) : null) : null,
    inclusions: g.inclusionsEnLigne ? [] : (d.inclusions ?? []).map(pourPolice).filter(Boolean),
    aNoter,
    forfait,
    choix: { titre: plusieurs ? "Choix offerts" : "Prix", rangees, note: noteChoix },
    echeancier: (d.echeancier ?? []).map(pourPolice).filter(Boolean),
    hypotheses: (d.hypotheses ?? []).map(pourPolice).filter(Boolean),
    exclusions: { intro: g.introExclusions, puces: exclusions, fin: g.introExclusions ? null : PHRASE_TRAVAUX_SUPPLEMENTAIRES },
    garantie: phraseGarantie(garantieDuBrouillon(d)),
    pourquoi: { ...pourquoiChoisir(id), avis },
    signer,
    mentionLegale: [`${id.nom} — ${id.raisonSociale}`, id.rbq, "Entrepreneur licencié et assuré"].filter(Boolean).join(" · "),
    pied: `${client === "________________" ? "Soumission" : client} · ${f ? "Soumission avec forfait" : LIBELLE_TYPE_SOUMISSION[opts.type]} · ${dateStr}`,
  };
}
