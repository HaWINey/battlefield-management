/**
 * Plan 25 : modèle du PDF de soumission DÉTAILLÉ (format « détaillé ») — module PUR (aucune base, aucun fichier).
 * Tout ce que le gabarit imprime est décidé ici (textes, montants, ordre des pages) ; lib/pdf/soumission-detaillee-pdf.tsx
 * ne fait que la mise en page. Montants : `taxesSur` / `montantsVersements` (mêmes arrondis que la signature) et le rabais
 * « ensemble » de `rabaisDuBrouillon` (même règle que calculerMontants).
 *
 * Une option sans contenu retombe sur un affichage simple (titre, description, travaux de l'estimation, prix).
 */
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { Identite } from "@/lib/organisation/identite";
import type { AvisGoogle } from "@/lib/avis-google-format";
import { taxesSur } from "@/lib/soumission-choix";
import { montantsVersements, momentsVersements, versementsDe } from "@/lib/soumission-versements";
import { garantieDuBrouillon, libelleDureeGarantie } from "@/lib/soumission-garantie";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { signataireSoumission } from "@/lib/organisation/voix";
import { argent, dateLongue, groupesDepuisEtapes, modeleSoumission, pourPolice } from "@/lib/soumission-document";
import { rabaisDuBrouillon } from "./montants";
import { lireContenu, numerosAjouts, rolesDepuisContenu, LIBELLE_RABAIS_ENSEMBLE, type ContenuOption, type ImagePdf, type SectionPdf } from "./contenu-pdf";
import type { BlocMateriauxSaisi } from "./blocs-materiaux";

/** Clé d'une image (le gabarit reçoit les octets par clé ; une image absente n'est jamais imprimée). */
export const cleImage = (im: Pick<ImagePdf, "source" | "ref" | "configurateurId">) => `${im.source}:${im.configurateurId ?? ""}:${im.ref}`;

export interface ImageModele { cle: string; legende: string | null }
export interface Montants4 { ht: string; tps: string; tvq: string; ttc: string }

export interface OptionModele {
  numero: number;
  surtitre: string;
  titre: string;
  intro: string | null;
  images: ImageModele[];
  surfaces: { lignes: { piece: string; pi2: string }[]; total: string } | null;
  note: string | null;
  colonnes: [SectionPdf[], SectionPdf[]];
  faitParClient: string[];
  /** Tient dans une demi-page : peut partager sa page avec une autre petite option. */
  compact: boolean;
  bandeau: { libelle: string; duree: string | null; prix: string; detail: string };
}

export interface BlocModele {
  titre: string;
  intro: string | null;
  tableaux: { entete: string; lignes: { nom: string; sousTitre: string | null; avantages: string; desavantages: string; prix: string; inclus: boolean }[] }[];
  conseils: string[];
}

export type PageCorps =
  | { type: "option"; options: OptionModele[] } // 1 option, ou 2 petites options sur la même page
  | { type: "materiaux"; bloc: BlocModele };

export interface RangeePrix extends Montants4 { libelle: string; numero: number | null; desc: string | null; accent: boolean; gras: boolean; seulHt?: boolean }

export interface ModeleDetaille {
  marque: string;
  enteteDroite: string;
  pied: string;
  piedDernier: string;
  couverture: {
    date: string;
    surtitre: string | null;
    titre: string;
    client: string;
    intro: string | null;
    image: (ImageModele & { legende: string }) | null;
    encadres: { libelle: string; nom: string; duree: string | null }[];
  };
  pages: PageCorps[];
  prix: { titre: string; intro: string; rangees: RangeePrix[]; noteChoix: string | null; lireCesPrix: string[]; nonInclus: string[]; conditions: string[] };
  ajouts: { intro: string; groupes: { titre: string; lignes: (Montants4 & { nom: string; desc: string | null })[] }[] } | null;
  photosAvant: (ImageModele & { legende: string | null })[];
  etapes: {
    intro: string;
    cartes: { titre: string; texte: string }[];
    colonnes: string[];
    lignes: { libelle: string; montants: string[]; accent: boolean }[];
    contact: string | null;
    garantie: string | null;
  };
  pourquoi: ReturnType<typeof modeleSoumission>["pourquoi"];
}

const NOMBRES = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit"];
const lettres = (n: number) => NOMBRES[n] ?? String(n);
const jours = (n: number) => `${String(n).replace(".", ",")} jour${n >= 2 ? "s" : ""}`;
const COURT: Record<string, string> = { "à la signature": "signature", "au début des travaux": "début", "à mi-chantier": "mi-chantier", "à la fin des travaux": "fin" };
const m4 = (ht: number): Montants4 => { const t = taxesSur(ht); return { ht: argent(t.ht), tps: argent(t.tps), tvq: argent(t.tvq), ttc: argent(t.ttc) }; };
/** « 41 610 $ » : prix rond du bandeau (sans cents s'il n'y en a pas). */
const prixRond = (n: number) => (Number.isInteger(n) ? argent(n).replace(",00", "") : argent(n));
/** « Ajout cuisine : comptoirs de quartz » → « Comptoirs de quartz ». */
const sansPrefixe = (t: string) => { const x = t.replace(/^(ajout|extra|option)\b[^:]*:\s*/i, "").trim(); return x ? x[0].toUpperCase() + x.slice(1) : t; };

/** Répartit les sections en deux colonnes : celles qui ont `colonne` y vont, les autres équilibrent le nombre de lignes. */
export function repartir(sections: SectionPdf[]): [SectionPdf[], SectionPdf[]] {
  const poids = (s: SectionPdf) => 1.6 + s.puces.reduce((n, p) => n + Math.ceil(p.length / 48), 0);
  const total = sections.reduce((n, s) => n + poids(s), 0);
  const g: SectionPdf[] = [];
  const d: SectionPdf[] = [];
  let gauche = 0;
  for (const s of sections) {
    if (s.colonne === 1) { g.push(s); gauche += poids(s); continue; }
    if (s.colonne === 2) { d.push(s); continue; }
    if (gauche < total / 2) { g.push(s); gauche += poids(s); } else d.push(s);
  }
  return [g, d];
}

export interface EntreeModele {
  d: SoumissionDraft;
  identite: Identite;
  emission: Date;
  numero?: string | null;
  avis?: AvisGoogle | null;
  /** Jours de chantier par option (estimation), même ordre que d.options. */
  durees?: (number | null)[];
  /** Blocs Matériaux par id. */
  blocs?: Record<string, BlocMateriauxSaisi>;
  /** Clés des images réellement disponibles (octets chargés). */
  disponibles?: Set<string>;
  /** Photos du dossier quand `photosAvant` n'est pas donné (clé + légende). */
  photosDossier?: ImageModele[];
}

export function modeleDetaille(e: EntreeModele): ModeleDetaille {
  const { d, identite } = e;
  const c = lireContenu(d.contenu ?? null) ?? {};
  const cs = c.soumission ?? {};
  const co = (n: number): ContenuOption => c.options?.[String(n)] ?? {};
  const dispo = (im: ImagePdf | null | undefined) => !!im && (!e.disponibles || e.disponibles.has(cleImage(im)));
  const options = rolesDepuisContenu(d.options, c);
  const ajouts = numerosAjouts(c);
  const parties = options.filter((o) => !ajouts.has(o.numero));
  const plusieurs = parties.length > 1;
  const dureeDe = (n: number) => co(n).dureeJours ?? (() => { const i = d.options.findIndex((o) => o.numero === n); const j = e.durees?.[i]; return j ? Math.max(0.5, Math.round(j * 2) / 2) : null; })();
  const nomCourt = (o: { numero: number; titre: string }) => co(o.numero).nomCourt ?? pourPolice(o.titre.split(/\s*:\s*/)[0]);
  const nomFamille = (d.client.nom ?? "").trim().split(/\s+/).slice(-1)[0] ?? "";
  const titre = cs.titre ?? pourPolice(d.projet);

  // ── Pages des parties ──────────────────────────────────────────────────────
  const optionModele = (o: (typeof options)[number]): OptionModele => {
    const x = co(o.numero);
    const avecContenu = Object.keys(x).length > 0;
    const sections: SectionPdf[] = x.sections?.length
      ? x.sections
      : [
          ...groupesDepuisEtapes(o.etapes ?? []).map((g, i) => ({ titre: g.sousTitre ?? (i ? "Suite des travaux" : "Travaux inclus"), puces: g.puces.map(pourPolice) })),
          ...((o.materiaux ?? []).length ? [{ titre: "Matériaux utilisés", puces: (o.materiaux ?? []).map(pourPolice) }] : []),
        ];
    const images = (x.images ?? []).filter(dispo).map((im) => ({ cle: cleImage(im), legende: im.legende ?? null }));
    const surfaces = x.surfaces?.length ? { lignes: x.surfaces.map((s) => ({ piece: s.piece, pi2: `${String(s.pi2).replace(".", ",")} pi²` })), total: `${String(x.surfaces.reduce((t, s) => t + s.pi2, 0)).replace(".", ",")} pi²` } : null;
    const puces = sections.reduce((n, s) => n + s.puces.length, 0);
    const duree = dureeDe(o.numero);
    const t = taxesSur(o.ht);
    return {
      numero: o.numero,
      surtitre: plusieurs ? `Option ${o.numero}` : "Le projet",
      titre: x.titrePdf ?? pourPolice(o.titre),
      intro: x.intro ?? (avecContenu ? null : pourPolice(o.description ?? "") || null),
      images,
      surfaces,
      note: x.note ?? null,
      colonnes: repartir(sections),
      faitParClient: x.faitParClient ?? [],
      compact: avecContenu && sections.length <= 1 && puces <= 8 && !x.materiauxId,
      bandeau: { libelle: plusieurs ? `Option ${o.numero} · ${nomCourt(o)}` : nomCourt(o), duree: duree ? `Environ ${jours(duree)} de travaux` : null, prix: prixRond(t.ht), detail: `avant taxes · ${argent(t.ttc)} taxes incluses` },
    };
  };
  const blocDe = (id: string | null | undefined): BlocModele | null => {
    const b = id ? e.blocs?.[id] : null;
    return b ? { titre: b.titre, intro: b.intro ?? null, tableaux: b.tableaux.map((t) => ({ entete: t.entete, lignes: t.lignes.map((l) => ({ ...l, sousTitre: l.sousTitre ?? null })) })), conseils: b.conseils ?? [] } : null;
  };
  // Petites options regroupées deux par page (détaillé : options 2 et 4), les grandes gardent leur ordre.
  const pages: PageCorps[] = [];
  const modeles = parties.map(optionModele);
  const place = new Set<number>();
  modeles.forEach((m, i) => {
    if (place.has(i)) return;
    place.add(i);
    const j = m.compact ? modeles.findIndex((x, k) => k > i && !place.has(k) && x.compact) : -1;
    if (j > 0) place.add(j);
    pages.push({ type: "option", options: j > 0 ? [m, modeles[j]] : [m] });
    const bloc = blocDe(co(m.numero).materiauxId);
    if (bloc) pages.push({ type: "materiaux", bloc });
  });

  // ── Prix ───────────────────────────────────────────────────────────────────
  const rabais = rabaisDuBrouillon({ options: d.options, contenu: d.contenu });
  const auChoix = parties.some((o) => o.role === "CHOIX");
  const n = lettres(parties.length);
  const rangees: RangeePrix[] = parties.map((o) => {
    const dj = dureeDe(o.numero);
    const desc = [co(o.numero).descCourte ?? null, dj ? `environ ${jours(dj)}` : null].filter(Boolean).join(" · ") || null;
    return { libelle: nomCourt(o), numero: plusieurs ? o.numero : null, desc, ...m4(o.ht), accent: false, gras: true };
  });
  const sommeParties = parties.reduce((t, o) => t + o.ht, 0);
  if (rabais) {
    rangees.push({ libelle: `Les ${n} parties prises séparément`, numero: null, desc: null, ...m4(sommeParties), accent: false, gras: false });
    rangees.push({ libelle: LIBELLE_RABAIS_ENSEMBLE, numero: null, desc: cs.rabaisNote ?? null, ht: argent(-rabais.ht), tps: "", tvq: "", ttc: "", accent: false, gras: false, seulHt: true });
    rangees.push({ libelle: `Les ${n} ensemble`, numero: null, desc: null, ...m4(sommeParties - rabais.ht), accent: true, gras: true });
  } else if (plusieurs && !auChoix) {
    rangees.push({ libelle: `Les ${n} ensemble`, numero: null, desc: null, ...m4(sommeParties), accent: true, gras: true });
  }
  const groupesChoix = [...new Set(parties.filter((o) => o.role === "CHOIX").map((o) => o.groupe ?? "choix"))];
  const versements = versementsDe(d);
  const moments = momentsVersements(versements.length);
  const egaux = versements.every((v) => v === versements[0]);
  const garantie = garantieDuBrouillon(d);
  const phraseGarantie = garantie ? (garantie.mention || `Garantie de ${libelleDureeGarantie(garantie.dureeMois)} sur nos travaux`) : null;
  const validite = /^\d+\s+jours?$/i.test(d.validite.trim()) ? `Prix valides ${d.validite.trim()}` : `Prix valides jusqu'au ${pourPolice(d.validite)}`;
  const conditions = [
    validite,
    "Choix final des finis avec les échantillons avant la commande",
    "Mesures à confirmer sur place après la signature, avant la commande des matériaux",
    egaux && versements.length > 1
      ? `Paiement en ${lettres(versements.length)} versements de ${versements[0]} % : ${moments.slice(0, -1).join(", ")} et ${moments[moments.length - 1]}`
      : `Paiement : ${versements.map((p, i) => `${p} % ${moments[i]}`).join(", ")}`,
    ...(phraseGarantie ? [phraseGarantie] : []),
    ...(cs.conditionsExtra ?? []),
  ];
  const avecAjouts = parties.some((p) => options.some((o) => ajouts.has(o.numero) && co(o.numero).parent === p.numero));
  const intro = !plusieurs
    ? "Le prix des travaux, avant et après taxes."
    : auChoix
      ? `Choisissez ${groupesChoix.length > 1 ? "une option dans chaque groupe" : "une des options"} : elles ne s'additionnent pas.${avecAjouts ? " Les ajouts sont à la page suivante." : ""}`
      : `Chaque partie peut être retenue seule.${rabais ? ` Si vous prenez les ${n} ensemble, c'est moins cher.` : ""}${avecAjouts ? " Les ajouts sont à la page suivante." : ""}`;

  // ── Ajouts, groupés par partie ─────────────────────────────────────────────
  const groupes = parties
    .map((p) => ({
      titre: nomCourt(p).toLocaleUpperCase("fr-CA"),
      lignes: options.filter((o) => ajouts.has(o.numero) && co(o.numero).parent === p.numero).map((o) => ({ nom: co(o.numero).nomCourt ?? sansPrefixe(pourPolice(o.titre)), desc: co(o.numero).descCourte ?? null, ...m4(o.ht) })),
    }))
    .filter((g) => g.lignes.length);

  // ── Prochaines étapes et versements ────────────────────────────────────────
  const ttcEnsemble = rabais ? taxesSur(sommeParties - rabais.ht).ttc : taxesSur(sommeParties).ttc;
  const lignesVersements = [
    ...parties.map((o) => ({ libelle: plusieurs ? `Option ${o.numero} · ${nomCourt(o)}` : nomCourt(o), montants: montantsVersements(taxesSur(o.ht).ttc, versements).map(argent), accent: false })),
    ...(plusieurs && !auChoix ? [{ libelle: `Les ${n} ensemble`, montants: montantsVersements(ttcEnsemble, versements).map(argent), accent: true }] : []),
  ];
  const suite = moments.slice(1);
  const cartes = cs.etapes?.length === 3 ? cs.etapes : [
    { titre: "Vous choisissez", texte: plusieurs ? "Les parties du projet, les ajouts et vos finis. Vous signez en ligne, au prix que vous voyez." : "Vos finis et les ajouts qui vous intéressent. Vous signez en ligne, au prix que vous voyez." },
    { titre: "On confirme et on commande", texte: `Dès la réception du premier versement de ${versements[0]} %, votre date de début est réservée. On confirme les mesures sur place et les finis avec les échantillons.` },
    { titre: "Les travaux", texte: `On réalise les travaux tels que décrits, avec un échéancier écrit.${suite.length ? ` ${suite.length > 1 ? "Les autres versements suivent" : "Le dernier versement suit"} ${suite.length > 1 ? `${suite.slice(0, -1).join(", ")} et ${suite[suite.length - 1]}` : suite[0]}.` : ""}` },
  ];
  const signataire = signataireSoumission(identite)?.split(",")[0] ?? null;
  const tel = telephoneSoumission(identite);
  const photosAvant = cs.photosAvant?.length
    ? cs.photosAvant.filter(dispo).map((im) => ({ cle: cleImage(im), legende: im.legende ?? null }))
    : (e.photosDossier ?? []).slice(0, 6);
  const imageCouverture = cs.imageCouverture && dispo(cs.imageCouverture) ? { cle: cleImage(cs.imageCouverture), legende: `${cs.imageCouverture.legende ? `${cs.imageCouverture.legende} ` : ""}Maquette d'intention : les couleurs et les proportions sont approximatives.` } : null;
  const piedBase = [identite.nom, identite.rbq, identite.site].filter(Boolean).join(" · ");

  return {
    // Lettres espacées par des espaces (le letterSpacing de react-pdf efface le texte d'un en-tête fixe).
    marque: identite.signature.toLocaleUpperCase("fr-CA").split("").join(" "),
    enteteDroite: [titre, nomFamille].filter(Boolean).join(" "),
    pied: piedBase,
    piedDernier: [identite.raisonSociale && identite.raisonSociale !== identite.nom ? `${identite.nom} — ${identite.raisonSociale}` : identite.nom, identite.rbq, identite.site].filter(Boolean).join(" · "),
    couverture: {
      date: `Soumission et concept · ${dateLongue(e.emission)}`,
      surtitre: cs.sousTitre ?? null,
      titre,
      client: pourPolice(d.client.nom ?? ""),
      intro: [d.client.adresse ? `${pourPolice(d.client.adresse).replace(/,?\s*[A-Z]\d[A-Z]\s?\d[A-Z]\d\s*$/i, "")}.` : null, cs.introCouverture ?? null].filter(Boolean).join(" ") || null,
      image: imageCouverture,
      encadres: parties.map((o) => { const dj = dureeDe(o.numero); return { libelle: plusieurs ? `Option ${o.numero}` : "Le projet", nom: nomCourt(o), duree: dj ? `Environ ${jours(dj)} de travaux` : null }; }),
    },
    pages,
    prix: {
      titre: plusieurs ? (auChoix ? "Les options du projet" : `Les ${n} parties du projet`) : "Le prix",
      intro,
      rangees,
      noteChoix: auChoix ? `Choisissez ${groupesChoix.length > 1 ? "une option dans chaque groupe" : "une des options"} : le total dépend de votre choix, calculé en direct sur la page de signature.` : null,
      lireCesPrix: cs.lireCesPrix ?? [],
      nonInclus: cs.nonInclus ?? [],
      conditions,
    },
    ajouts: groupes.length ? { intro: "Les prix de base restent simples. Chaque ajout se prend seul et s'additionne à la partie choisie.", groupes } : null,
    photosAvant,
    etapes: {
      intro: cs.introEtapes ?? (plusieurs ? "Dites-nous quelles parties vous retenez : on ajuste la soumission au besoin et vous la signez en ligne." : "Vous signez en ligne, au prix que vous voyez ; on s'occupe du reste."),
      cartes,
      colonnes: versements.map((p, i) => `${p} % ${COURT[moments[i]] ?? moments[i]}`),
      lignes: lignesVersements,
      contact: signataire || tel ? `Des questions ? ${[signataire, tel].filter(Boolean).join(" · ")}` : null,
      garantie: phraseGarantie ? `${phraseGarantie}.` : null,
    },
    pourquoi: modeleSoumission(d, { identite, type: "RENOVATION_INTERIEURE", emission: e.emission, numero: e.numero ?? null, avis: e.avis ?? null }).pourquoi,
  };
}
