/**
 * Calculateur de vrac (lot 9, L9-03, première vague) — module PUR, sans base de données : importable par la page
 * /terrassement/calculateur (côté client), par le pont MCP (module « terrassement ») et par les tests.
 *
 * Trois états d'un même volume de matériau :
 *  - EN_PLACE : dans le sol avant l'excavation (déblais) ; pour un granulat livré, on le confond avec l'état compacté
 *    (foisonnement = compaction dans la table) ;
 *  - FOISONNE : en vrac, dans la benne du camion (c'est ce volume qui se transporte) ;
 *  - COMPACTE : posé et compacté dans l'ouvrage (fondation, remblai).
 * Facteurs : foisonnement = V foisonné ÷ V en place ; compaction = V foisonné ÷ V compacté ;
 * densiteTm3 = tonnes MÉTRIQUES par m³ FOISONNÉ (tonnes = V foisonné × densité), comme l'estimateur
 * (lib/estimate/seed-donnees.ts : PIERRE_034 = V compacté × compactionPierre × densitePierreTm3).
 *
 * Voyages : la capacité du camion en tonnes ET en volume (foisonné) ; la plus contraignante décide. Une réduction de
 * charge (ex. dégel) ne réduit que la capacité en tonnes.
 *
 * TOUTES les valeurs des tables ci-dessous sont des VALEURS PAR DÉFAUT À VALIDER (bons de pesée et fiches réelles de
 * l'entreprise, décision Q1 du plan) : rien n'en dépend ailleurs dans le CRM.
 */

// ── Conversions exactes (pied international : 0,3048 m) ─────────────────────────────────────────────────────────
export const M_PAR_PI = 0.3048;
export const M_PAR_PO = 0.0254;
export const M_PAR_VG = 0.9144;
export const M2_PAR_PI2 = M_PAR_PI * M_PAR_PI; // 0,09290304
export const M2_PAR_VG2 = M_PAR_VG * M_PAR_VG; // 0,83612736
export const M3_PAR_PI3 = M_PAR_PI * M_PAR_PI * M_PAR_PI; // 0,028316846592
export const M3_PAR_VG3 = M_PAR_VG * M_PAR_VG * M_PAR_VG; // 0,764554857984

export type UniteLongueur = "m" | "cm" | "mm" | "pi" | "po";
export type UniteSurface = "m2" | "pi2" | "vg2";
export type UniteVolume = "m3" | "vg3" | "pi3";
export type EtatVolume = "EN_PLACE" | "FOISONNE" | "COMPACTE";

export const UNITES_LONGUEUR: Record<UniteLongueur, { libelle: string; m: number }> = {
  m: { libelle: "m", m: 1 },
  cm: { libelle: "cm", m: 0.01 },
  mm: { libelle: "mm", m: 0.001 },
  pi: { libelle: "pi", m: M_PAR_PI },
  po: { libelle: "po", m: M_PAR_PO },
};
export const UNITES_SURFACE: Record<UniteSurface, { libelle: string; m2: number }> = {
  m2: { libelle: "m²", m2: 1 },
  pi2: { libelle: "pi²", m2: M2_PAR_PI2 },
  vg2: { libelle: "vg²", m2: M2_PAR_VG2 },
};
export const UNITES_VOLUME: Record<UniteVolume, { libelle: string; m3: number }> = {
  m3: { libelle: "m³", m3: 1 },
  vg3: { libelle: "vg³", m3: M3_PAR_VG3 },
  pi3: { libelle: "pi³", m3: M3_PAR_PI3 },
};
export const ETATS: Record<EtatVolume, string> = {
  EN_PLACE: "en place (dans le sol, avant excavation)",
  FOISONNE: "foisonné (en vrac, dans le camion)",
  COMPACTE: "compacté (posé dans l'ouvrage)",
};

export const versMetres = (valeur: number, unite: UniteLongueur): number => valeur * UNITES_LONGUEUR[unite].m;
export const versM2 = (valeur: number, unite: UniteSurface): number => valeur * UNITES_SURFACE[unite].m2;
export const versM3 = (valeur: number, unite: UniteVolume): number => valeur * UNITES_VOLUME[unite].m3;
export const depuisM3 = (m3: number, unite: UniteVolume): number => m3 / UNITES_VOLUME[unite].m3;

// ── Tables par défaut (À VALIDER) ───────────────────────────────────────────────────────────────────────────────
export interface MateriauVrac {
  code: string;
  nom: string;
  /** t métriques par m³ FOISONNÉ. */
  densiteTm3: number;
  /** V foisonné ÷ V en place. */
  foisonnement: number;
  /** V foisonné ÷ V compacté. */
  compaction: number;
  note?: string;
}

/** Valeurs typiques, PAR DÉFAUT À VALIDER avec les bons de pesée de l'entreprise. */
export const MATERIAUX_VRAC: readonly MateriauVrac[] = [
  { code: "TERRE_VEGETALE", nom: "Terre végétale", densiteTm3: 1.15, foisonnement: 1.35, compaction: 1.3 },
  { code: "DEBLAIS", nom: "Terre ordinaire (déblais)", densiteTm3: 1.45, foisonnement: 1.25, compaction: 1.4, note: "foisonnement = constante foisonnementDeblais de l'estimateur" },
  { code: "ARGILE", nom: "Argile", densiteTm3: 1.4, foisonnement: 1.35, compaction: 1.45 },
  { code: "SABLE", nom: "Sable", densiteTm3: 1.55, foisonnement: 1.12, compaction: 1.15 },
  { code: "MG20", nom: "Gravier concassé 0-¾ (MG-20)", densiteTm3: 1.7, foisonnement: 1.15, compaction: 1.15, note: "mêmes valeurs que densitePierreTm3 et compactionPierre de l'estimateur" },
  { code: "MG56", nom: "Gravier concassé 0-2½ (MG-56)", densiteTm3: 1.75, foisonnement: 1.15, compaction: 1.15 },
  { code: "PIERRE_NETTE", nom: "Pierre nette ¾", densiteTm3: 1.5, foisonnement: 1.05, compaction: 1.05 },
  { code: "POUSSIERE_PIERRE", nom: "Poussière de pierre", densiteTm3: 1.6, foisonnement: 1, compaction: 1, note: "comme l'estimateur (densitePoussiereTm3, sans compaction)" },
  { code: "ASPHALTE_RECYCLE", nom: "Asphalte recyclé (concassé)", densiteTm3: 1.35, foisonnement: 1.35, compaction: 1.35 },
  { code: "BETON_CONCASSE", nom: "Béton concassé", densiteTm3: 1.45, foisonnement: 1.25, compaction: 1.25 },
  { code: "ROC_DYNAMITE", nom: "Roc dynamité", densiteTm3: 1.75, foisonnement: 1.5, compaction: 1.3 },
];

export interface CamionVrac {
  code: string;
  nom: string;
  capaciteTonnes: number;
  /** Volume de la benne, en m³ foisonnés. */
  capaciteM3: number;
}

/** Camions types, PAR DÉFAUT À VALIDER (charge légale réelle selon le camion et la période). */
export const CAMIONS_VRAC: readonly CamionVrac[] = [
  { code: "SIX_ROUES", nom: "Camion 6 roues", capaciteTonnes: 5, capaciteM3: 4 },
  { code: "DIX_ROUES", nom: "Camion 10 roues", capaciteTonnes: 12, capaciteM3: 10 },
  { code: "DOUZE_ROUES", nom: "Camion 12 roues", capaciteTonnes: 17, capaciteM3: 14 },
  { code: "SEMI_BENNE", nom: "Semi-remorque à benne", capaciteTonnes: 30, capaciteM3: 23 },
];

export const AVIS_VALEURS_DEFAUT = "Densités, foisonnements, compactions et capacités de camion : valeurs par défaut à valider avec les bons de pesée.";

// ── Calcul ──────────────────────────────────────────────────────────────────────────────────────────────────────
export interface EntreeVrac {
  /** Surface × épaisseur… */
  surface?: { valeur: number; unite: UniteSurface };
  epaisseur?: { valeur: number; unite: UniteLongueur };
  /** …ou un volume. */
  volume?: { valeur: number; unite: UniteVolume };
  /** État du volume donné (surface × épaisseur d'une excavation = EN_PLACE ; d'une fondation = COMPACTE). */
  etat: EtatVolume;
  /** Code de MATERIAUX_VRAC. */
  materiau: string;
  /** Remplace une ou plusieurs valeurs du matériau (valeurs réelles connues). */
  facteurs?: Partial<Pick<MateriauVrac, "densiteTm3" | "foisonnement" | "compaction">>;
  /** Code de CAMIONS_VRAC ou capacités propres ; absent = pas de calcul de voyages. */
  camion?: string | { capaciteTonnes?: number; capaciteVolume?: { valeur: number; unite: UniteVolume } };
  /** Réduction de la charge permise en tonnes, en % (ex. dégel). */
  reductionChargePct?: number;
}

export interface Volumes { enPlace: number; foisonne: number; compacte: number }

export interface ResultatVrac {
  ok: true;
  materiau: MateriauVrac & { modifie: boolean };
  /** Volume donné, converti en m³. */
  volumeDonneM3: number;
  etat: EtatVolume;
  m3: Volumes;
  vg3: Volumes;
  tonnes: number;
  voyages: null | {
    nombre: number;
    /** Ce qui limite chaque voyage. */
    limitant: "TONNES" | "VOLUME";
    camion: string;
    capaciteTonnes: number | null;
    capaciteM3: number | null;
    /** Charge moyenne d'un voyage (tonnes, m³ foisonnés). */
    chargeTonnes: number;
    chargeM3: number;
  };
  avertissements: string[];
}

export type IssueVrac = ResultatVrac | { ok: false; error: string };

const positif = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
/** Arrondi au-dessus, sans compter un voyage de trop pour une erreur d'arrondi (30,0000000001 → 30). */
const plafond = (x: number): number => Math.ceil(x - 1e-9);
export const arrondi = (x: number, decimales: number): number => {
  const f = 10 ** decimales;
  return Math.round(x * f) / f;
};

export function trouverMateriau(code: string): MateriauVrac | undefined {
  const c = code.trim().toUpperCase();
  return MATERIAUX_VRAC.find((m) => m.code === c);
}
export function trouverCamion(code: string): CamionVrac | undefined {
  const c = code.trim().toUpperCase();
  return CAMIONS_VRAC.find((m) => m.code === c);
}

export function calculerVrac(e: EntreeVrac): IssueVrac {
  if (!(e.etat in ETATS)) return { ok: false, error: "État du volume inconnu (EN_PLACE, FOISONNE ou COMPACTE)." };
  const base = trouverMateriau(e.materiau ?? "");
  if (!base) return { ok: false, error: `Matériau inconnu : ${e.materiau}. Codes : ${MATERIAUX_VRAC.map((m) => m.code).join(", ")}.` };

  // Volume donné, en m³.
  let volumeDonneM3: number;
  if (e.volume) {
    if (!positif(e.volume.valeur) || !(e.volume.unite in UNITES_VOLUME)) return { ok: false, error: "Volume invalide (nombre positif, unité m3, vg3 ou pi3)." };
    volumeDonneM3 = versM3(e.volume.valeur, e.volume.unite);
  } else if (e.surface && e.epaisseur) {
    if (!positif(e.surface.valeur) || !(e.surface.unite in UNITES_SURFACE)) return { ok: false, error: "Surface invalide (nombre positif, unité m2, pi2 ou vg2)." };
    if (!positif(e.epaisseur.valeur) || !(e.epaisseur.unite in UNITES_LONGUEUR)) return { ok: false, error: "Épaisseur invalide (nombre positif, unité m, cm, mm, pi ou po)." };
    volumeDonneM3 = versM2(e.surface.valeur, e.surface.unite) * versMetres(e.epaisseur.valeur, e.epaisseur.unite);
  } else return { ok: false, error: "Donner un volume, ou une surface et une épaisseur." };

  // Facteurs du matériau (valeurs propres permises).
  const f = e.facteurs ?? {};
  for (const k of ["densiteTm3", "foisonnement", "compaction"] as const) {
    if (f[k] !== undefined && !positif(f[k])) return { ok: false, error: `${k} doit être un nombre positif.` };
  }
  const mat = { ...base, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) } as MateriauVrac;
  const modifie = mat.densiteTm3 !== base.densiteTm3 || mat.foisonnement !== base.foisonnement || mat.compaction !== base.compaction;

  const avertissements: string[] = [AVIS_VALEURS_DEFAUT];
  if (mat.foisonnement < 1) avertissements.push("Foisonnement inférieur à 1 : le matériau prendrait moins de place une fois excavé (à vérifier).");
  if (mat.compaction < 1) avertissements.push("Compaction inférieure à 1 : le matériau prendrait plus de place une fois compacté (à vérifier).");

  // Les trois volumes.
  const foisonne = e.etat === "FOISONNE" ? volumeDonneM3 : e.etat === "EN_PLACE" ? volumeDonneM3 * mat.foisonnement : volumeDonneM3 * mat.compaction;
  const m3: Volumes = { enPlace: foisonne / mat.foisonnement, foisonne, compacte: foisonne / mat.compaction };
  const tonnes = foisonne * mat.densiteTm3;

  // Voyages.
  let voyages: ResultatVrac["voyages"] = null;
  if (e.camion !== undefined && e.camion !== null && e.camion !== "") {
    let nom: string;
    let capT: number | null;
    let capM3: number | null;
    if (typeof e.camion === "string") {
      const c = trouverCamion(e.camion);
      if (!c) return { ok: false, error: `Camion inconnu : ${e.camion}. Codes : ${CAMIONS_VRAC.map((x) => x.code).join(", ")}.` };
      nom = c.nom;
      capT = c.capaciteTonnes;
      capM3 = c.capaciteM3;
    } else {
      nom = "Camion (capacités données)";
      capT = e.camion.capaciteTonnes ?? null;
      const v = e.camion.capaciteVolume;
      if (capT !== null && !positif(capT)) return { ok: false, error: "Capacité du camion en tonnes invalide." };
      if (v && (!positif(v.valeur) || !(v.unite in UNITES_VOLUME))) return { ok: false, error: "Capacité du camion en volume invalide." };
      capM3 = v ? versM3(v.valeur, v.unite) : null;
      if (capT === null && capM3 === null) return { ok: false, error: "Donner la capacité du camion en tonnes ou en volume." };
    }
    const reduction = e.reductionChargePct ?? 0;
    if (!Number.isFinite(reduction) || reduction < 0 || reduction >= 100) return { ok: false, error: "Réduction de charge invalide (de 0 à moins de 100 %)." };
    if (reduction > 0 && capT !== null) {
      capT = capT * (1 - reduction / 100);
      avertissements.push(`Charge réduite de ${arrondi(reduction, 1)} % : ${arrondi(capT, 2)} t par voyage au plus.`);
    } else if (reduction > 0) avertissements.push("Réduction de charge ignorée : la capacité du camion en tonnes n'est pas connue.");
    const parTonnes = capT !== null ? plafond(tonnes / capT) : 0;
    const parVolume = capM3 !== null ? plafond(foisonne / capM3) : 0;
    const nombre = Math.max(parTonnes, parVolume, 1);
    voyages = {
      nombre,
      limitant: parTonnes >= parVolume ? "TONNES" : "VOLUME",
      camion: nom,
      capaciteTonnes: capT !== null ? arrondi(capT, 3) : null,
      capaciteM3: capM3 !== null ? arrondi(capM3, 3) : null,
      chargeTonnes: arrondi(tonnes / nombre, 2),
      chargeM3: arrondi(foisonne / nombre, 3),
    };
    if (capT === null) avertissements.push("Capacité en tonnes inconnue : voyages comptés au volume seulement (le camion pourrait être en surcharge).");
  }

  const r3 = (v: Volumes): Volumes => ({ enPlace: arrondi(v.enPlace, 3), foisonne: arrondi(v.foisonne, 3), compacte: arrondi(v.compacte, 3) });
  return {
    ok: true,
    materiau: { ...mat, modifie },
    volumeDonneM3: arrondi(volumeDonneM3, 3),
    etat: e.etat,
    m3: r3(m3),
    vg3: r3({ enPlace: depuisM3(m3.enPlace, "vg3"), foisonne: depuisM3(m3.foisonne, "vg3"), compacte: depuisM3(m3.compacte, "vg3") }),
    tonnes: arrondi(tonnes, 2),
    voyages,
    avertissements,
  };
}

const nb = (x: number, d = 2): string => x.toLocaleString("fr-CA", { maximumFractionDigits: d });

/** Résumé en texte (à copier dans une note, un courriel interne ou une estimation). Aucun prix. */
export function texteVrac(r: ResultatVrac): string {
  const m = r.materiau;
  const lignes = [
    `Vrac : ${m.nom}${m.modifie ? " (valeurs modifiées)" : ""}`,
    `Volume donné : ${nb(r.volumeDonneM3, 3)} m³ ${ETATS[r.etat]}`,
    `En place : ${nb(r.m3.enPlace)} m³ (${nb(r.vg3.enPlace)} vg³)`,
    `Foisonné (transport) : ${nb(r.m3.foisonne)} m³ (${nb(r.vg3.foisonne)} vg³)`,
    `Compacté : ${nb(r.m3.compacte)} m³ (${nb(r.vg3.compacte)} vg³)`,
    `Masse : ${nb(r.tonnes)} t métriques`,
  ];
  if (r.voyages) {
    const v = r.voyages;
    lignes.push(`Voyages : ${v.nombre} × ${v.camion} (limité par ${v.limitant === "TONNES" ? "le poids" : "le volume"} ; ${nb(v.chargeTonnes)} t et ${nb(v.chargeM3)} m³ par voyage en moyenne)`);
  }
  lignes.push(`Facteurs : densité ${nb(m.densiteTm3, 3)} t/m³ foisonné, foisonnement ${nb(m.foisonnement, 3)}, compaction ${nb(m.compaction, 3)}`);
  for (const a of r.avertissements) lignes.push(`Note : ${a}`);
  return lignes.join("\n");
}
