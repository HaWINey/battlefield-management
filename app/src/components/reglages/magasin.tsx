"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { trouverOnglet } from "@/lib/reglages/onglets";
import {
  annuler as annulerPur,
  compterModifications,
  inscrire as inscrirePur,
  lireGardees,
  marquerEnregistree,
  modifier as modifierPur,
  rebaser,
  restaurer,
  sectionsModifiees,
  type Compte,
  type EtatModifications,
  type Valeurs,
} from "@/lib/reglages/modifications";
import { ENREGISTREURS } from "./enregistreurs";

/**
 * Magasin « Enregistrer tout » des Réglages (lot R3). Fourni par la fenêtre (dans le gabarit de la route interceptée :
 * il survit au passage d'un onglet à l'autre) et par la pleine page. Les changements non enregistrés sont aussi gardés
 * dans l'onglet du navigateur (sessionStorage, par organisation et utilisateur) : retour du navigateur, rechargement ou
 * onglet changé en pleine page ne les perdent pas ; ils réapparaissent à la prochaine ouverture des Réglages.
 */

export type ResultatSection = { ok: true } | { ok: false; error: string };

interface Magasin {
  mode: "fenetre" | "page";
  etat: EtatModifications;
  compte: Compte;
  resultats: Record<string, ResultatSection>;
  enCours: boolean;
  modifier(id: string, champs: Valeurs, initial: Valeurs): void;
  inscrire(id: string, initial: Valeurs): void;
  annuler(id?: string): void;
  /** Enregistre les sections modifiées (ou celles données), une par une, par leurs actions serveur. Vrai si tout a réussi. */
  enregistrerTout(ids?: string[]): Promise<boolean>;
  /** Fermeture voulue (après confirmation) : rien à signaler au démontage ; `abandon` oublie aussi les changements gardés. */
  fermetureVoulue(abandon?: boolean): void;
  /** Pleine page : navigation vers un autre onglet (les changements suivent, pas d'avertissement du navigateur). */
  navigationInterne(): void;
}

const Contexte = createContext<Magasin | null>(null);
export const useMagasinReglages = () => useContext(Contexte);

function sans<T>(r: Record<string, T>, id: string): Record<string, T> {
  const copie = { ...r };
  delete copie[id];
  return copie;
}

export const libelleSection = (id: string) => trouverOnglet(id)?.label ?? id;

export function MagasinReglages({ mode, espace, children }: { mode: "fenetre" | "page"; espace: string; children: React.ReactNode }) {
  const router = useRouter();
  const cle = `reglages:modifications:${espace}`;
  const [etat, setEtat] = useState<EtatModifications>({});
  const [resultats, setResultats] = useState<Record<string, ResultatSection>>({});
  const [enCours, setEnCours] = useState(false);
  const [hydrate, setHydrate] = useState(false);
  const etatRef = useRef(etat);
  etatRef.current = etat;
  const voulue = useRef(false);
  const interne = useRef(false);
  const compte = useMemo(() => compterModifications(etat), [etat]);

  // Reprise de ce qui a été gardé dans l'onglet du navigateur.
  useEffect(() => {
    let gardees: EtatModifications = {};
    try { gardees = lireGardees(window.sessionStorage.getItem(cle)); } catch { /* stockage indisponible */ }
    if (Object.keys(gardees).length > 0) setEtat((e) => restaurer(e, gardees));
    setHydrate(true);
  }, [cle]);

  useEffect(() => {
    if (!hydrate) return;
    try {
      const m = sectionsModifiees(etat);
      if (Object.keys(m).length > 0) window.sessionStorage.setItem(cle, JSON.stringify(m));
      else window.sessionStorage.removeItem(cle);
    } catch { /* stockage indisponible */ }
  }, [etat, hydrate, cle]);

  // Démontage sans confirmation (retour du navigateur, lien vers une autre page) : changements gardés, on le dit.
  useEffect(() => () => {
    if (!voulue.current && compterModifications(etatRef.current).total > 0) {
      toast.info("Réglages : changements non enregistrés gardés. Rouvrez les Réglages pour les enregistrer.");
    }
  }, []);

  // Pleine page : quitter le site avec des changements → avertissement du navigateur.
  useEffect(() => {
    if (mode !== "page" || compte.total === 0) return;
    const avant = (e: BeforeUnloadEvent) => {
      if (interne.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avant);
    return () => window.removeEventListener("beforeunload", avant);
  }, [mode, compte.total]);

  const oublierResultat = (id: string) => setResultats((r) => (id in r ? sans(r, id) : r));

  const modifier = useCallback((id: string, champs: Valeurs, initial: Valeurs) => {
    setEtat((e) => modifierPur(inscrirePur(e, id, initial), id, champs));
    oublierResultat(id);
  }, []);

  const inscrire = useCallback((id: string, initial: Valeurs) => setEtat((e) => inscrirePur(e, id, initial)), []);

  const annuler = useCallback((id?: string) => {
    setEtat((e) => annulerPur(e, id));
    setResultats((r) => (id === undefined ? {} : sans(r, id)));
  }, []);

  const enregistrerTout = useCallback(async (ids?: string[]) => {
    const aFaire = (ids ?? Object.keys(compterModifications(etatRef.current).parSection)).filter((id) => etatRef.current[id]);
    if (aFaire.length === 0) return true;
    setEnCours(true);
    let toutOk = true;
    let unOk = false;
    const res: Record<string, ResultatSection> = {};
    try {
      for (const id of aFaire) {
        const envoyees = { ...etatRef.current[id].courant };
        const enr = ENREGISTREURS[id];
        let r: ResultatSection;
        if (!enr) r = { ok: false, error: "Cette section ne s'enregistre pas d'ici." };
        else {
          try {
            const x = await enr(envoyees);
            r = x.ok ? { ok: true } : { ok: false, error: x.error ?? "Erreur" };
          } catch (e) {
            r = { ok: false, error: e instanceof Error && e.message ? e.message : "Erreur d'enregistrement" };
          }
        }
        res[id] = r;
        if (r.ok) {
          unOk = true;
          // Mise à jour immédiate de la référence : la section suivante lit un état à jour.
          etatRef.current = marquerEnregistree(etatRef.current, id, envoyees);
          setEtat((e) => marquerEnregistree(e, id, envoyees));
        } else toutOk = false;
      }
    } finally {
      setEnCours(false);
    }
    setResultats((r) => ({ ...r, ...res }));
    if (unOk) router.refresh();
    const echecs = Object.entries(res).filter(([, r]) => !r.ok);
    if (echecs.length === 0) toast.success(aFaire.length > 1 ? "Tous les changements sont enregistrés" : `${libelleSection(aFaire[0])} : enregistré`);
    else toast.error(`Non enregistré : ${echecs.map(([id]) => libelleSection(id)).join(", ")}`);
    return toutOk;
  }, [router]);

  const valeur = useMemo<Magasin>(() => ({
    mode, etat, compte, resultats, enCours, modifier, inscrire, annuler, enregistrerTout,
    fermetureVoulue: (abandon?: boolean) => {
      voulue.current = true;
      if (abandon || compterModifications(etatRef.current).total === 0) {
        try { window.sessionStorage.removeItem(cle); } catch { /* stockage indisponible */ }
      }
    },
    navigationInterne: () => { interne.current = true; },
  }), [mode, etat, compte, resultats, enCours, modifier, inscrire, annuler, enregistrerTout, cle]);

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

/**
 * Valeurs d'un formulaire de réglages. Dans les Réglages : tenues par le magasin (gardées d'un onglet à l'autre,
 * enregistrées par « Enregistrer tout ») ; ailleurs : état local, le formulaire garde son propre bouton.
 */
export function useValeursSection<V extends Valeurs>(id: string, initial: V) {
  const magasin = useMagasinReglages();
  const [local, setLocal] = useState<V>(initial);
  const cleInitial = JSON.stringify(initial);
  const initialStable = useMemo(() => initial, [cleInitial]); // eslint-disable-line react-hooks/exhaustive-deps

  const inscrire = magasin?.inscrire;
  useEffect(() => { inscrire?.(id, initialStable); }, [inscrire, id, initialStable]);
  // Hors magasin : nouvelles valeurs du serveur (rafraîchissement après enregistrement ou téléversement).
  useEffect(() => { if (!magasin) setLocal(initialStable); }, [initialStable]); // eslint-disable-line react-hooks/exhaustive-deps

  const entree = magasin?.etat[id];
  const valeurs = useMemo(
    () => (magasin ? ((entree ? rebaser(entree, initialStable).courant : initialStable) as V) : local),
    [magasin, entree, initialStable, local],
  );
  const modifierMagasin = magasin?.modifier;
  const maj = useCallback((champs: Partial<V>) => {
    if (modifierMagasin) modifierMagasin(id, champs as Valeurs, initialStable);
    else setLocal((a) => ({ ...a, ...champs }));
  }, [modifierMagasin, id, initialStable]);

  const resultat = magasin?.resultats[id];
  return {
    valeurs,
    maj,
    dansMagasin: !!magasin,
    erreur: resultat && !resultat.ok ? resultat.error : null,
    modifiee: !!magasin && (magasin.compte.parSection[id] ?? 0) > 0,
    enregistrer: magasin ? () => magasin.enregistrerTout([id]) : null,
    enCours: magasin?.enCours ?? false,
  };
}
