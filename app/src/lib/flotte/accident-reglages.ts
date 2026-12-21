/**
 * Validation des réglages d'urgence et CNESST (étape c, 2026-12-11) : fonction PURE, utilisée par l'action
 * sst.urgence.reglages (app/(app)/sante-securite/reglages/actions.ts). Seules les clés présentes dans l'entrée sont
 * renvoyées dans `partiel` (les autres réglages ne bougent pas).
 */
import type { ContactUrgence, ElementGabarit, Etape, ReglagesFlotte } from "./reglages";

type Cles = "contactsUrgence" | "marcheRoute" | "marcheTravail" | "seuilDommagesCnesst" | "suiviCnesst" | "liensCnesst";
export type ReglagesUrgence = Pick<ReglagesFlotte, Cles>;

export const MAX_CONTACTS_URGENCE = 2;

const t = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");
const tableau = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)) : [];

/** Clé stable d'un libellé (même forme que les départs de reglages.ts). */
export function cleDe(libelle: string): string {
  return libelle.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "element";
}

/** Numéro nord-américain lisible (10 chiffres), sinon null. */
export function telephoneValide(v: string): string | null {
  const c = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (c.length !== 10) return null;
  return `${c.slice(0, 3)} ${c.slice(3, 6)}-${c.slice(6)}`;
}

export function normaliserReglagesUrgence(
  entree: Partial<Record<Cles, unknown>> | null | undefined,
  actuels: ReglagesUrgence,
): { ok: true; partiel: Partial<ReglagesUrgence> } | { ok: false; error: string } {
  const e = (entree ?? {}) as Partial<Record<Cles, unknown>>;
  const partiel: Partial<ReglagesUrgence> = {};

  if (e.contactsUrgence !== undefined) {
    const contacts: ContactUrgence[] = [];
    for (const c of tableau(e.contactsUrgence)) {
      const nom = t(c.nom, 120);
      const brut = t(c.telephone, 40);
      if (!nom && !brut) continue;
      const tel = telephoneValide(brut);
      if (!tel) return { ok: false, error: `Téléphone invalide pour « ${nom || "contact"} » : 10 chiffres attendus.` };
      if (!nom) return { ok: false, error: `Nom manquant pour le contact ${tel}.` };
      contacts.push({ nom, telephone: tel });
    }
    if (contacts.length > MAX_CONTACTS_URGENCE) return { ok: false, error: `${MAX_CONTACTS_URGENCE} contacts d'urgence au plus.` };
    partiel.contactsUrgence = contacts;
  }

  for (const k of ["marcheRoute", "marcheTravail"] as const) {
    if (e[k] === undefined) continue;
    const etapes: Etape[] = tableau(e[k])
      .map((x) => ({ titre: t(x.titre, 120), texte: t(x.texte, 600) }))
      .filter((x) => x.titre || x.texte)
      .map((x) => ({ titre: x.titre || "Étape", texte: x.texte }));
    if (etapes.length > 15) return { ok: false, error: "15 étapes au plus par marche à suivre." };
    partiel[k] = etapes;
  }

  if (e.seuilDommagesCnesst !== undefined) {
    const v = e.seuilDommagesCnesst;
    if (v === null || v === "") partiel.seuilDommagesCnesst = null;
    else {
      const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Seuil des dommages CNESST : montant invalide." };
      partiel.seuilDommagesCnesst = Math.round(n * 100) / 100;
    }
  }

  if (e.suiviCnesst !== undefined) {
    const existantes = new Set(actuels.suiviCnesst.map((x) => x.cle));
    const vues = new Set<string>();
    const suivi: ElementGabarit[] = [];
    for (const x of tableau(e.suiviCnesst)) {
      const libelle = t(x.libelle, 200);
      if (!libelle) continue;
      // Clé gardée si elle existe déjà (les cases cochées du registre y sont rattachées), sinon tirée du libellé.
      const demandee = t(x.cle, 60);
      let cle = demandee && (existantes.has(demandee) || /^[a-z0-9_]+$/.test(demandee)) ? demandee : cleDe(libelle);
      let n = 2;
      const base = cle;
      while (vues.has(cle)) cle = `${base}_${n++}`;
      vues.add(cle);
      suivi.push({ cle, libelle });
    }
    if (suivi.length > 30) return { ok: false, error: "30 éléments de suivi au plus." };
    partiel.suiviCnesst = suivi;
  }

  if (e.liensCnesst !== undefined) {
    const liens: { libelle: string; url: string }[] = [];
    for (const x of tableau(e.liensCnesst)) {
      const libelle = t(x.libelle, 200);
      const url = t(x.url, 500);
      if (!libelle && !url) continue;
      if (!/^https:\/\/[^\s]+$/i.test(url)) return { ok: false, error: `Lien invalide (« ${libelle || url} ») : adresse https:// attendue.` };
      liens.push({ libelle: libelle || url, url });
    }
    if (liens.length > 20) return { ok: false, error: "20 liens au plus." };
    partiel.liensCnesst = liens;
  }

  return { ok: true, partiel };
}
