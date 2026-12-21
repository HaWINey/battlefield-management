/**
 * L11-10 (1re vague) : logique pure des erreurs sous le champ (sans React, testée à part).
 *
 * Convention : un formulaire déclare ses règles `{ [name]: (valeur) => message | null }` ; à la sortie d'un champ on
 * vérifie ce champ, à l'envoi on vérifie tout et le focus va au 1er champ fautif (ordre des règles). Le serveur garde
 * sa propre validation (zod) : son `error` reste affiché sous le formulaire, comme avant (MCP inchangé).
 */

export type RegleChamp = (valeur: string) => string | null;
export type ErreursChamps = Partial<Record<string, string>>;

/** Identifiants dérivés d'un champ : message d'erreur et texte d'aide reliés par aria-describedby. */
export function idsChamp(id: string) {
  return { erreur: `${id}-erreur`, aide: `${id}-aide` };
}

/** Valeur d'aria-describedby : aide puis erreur (seulement celles affichées) + un describedby déjà présent. */
export function decritPar(id: string, o: { erreur?: boolean; aide?: boolean; existant?: string }): string | undefined {
  const ids = idsChamp(id);
  const v = [o.existant, o.aide ? ids.aide : null, o.erreur ? ids.erreur : null].filter(Boolean).join(" ");
  return v || undefined;
}

export const regles = {
  requis: (message = "Ce champ est requis."): RegleChamp => (v) => (v.trim() ? null : message),
  /** Courriel facultatif : vide accepté ; sinon forme « nom@domaine.ext ». */
  courriel: (message = "Courriel invalide (ex. nom@domaine.ca)."): RegleChamp => (v) =>
    !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : message,
  /**
   * Téléphone facultatif : vide accepté ; sinon au moins 10 chiffres (indicatif compris). Plus de 10 permis
   * (« 1 418… », poste) : on ne bloque pas une fiche existante pour une extension.
   */
  telephone: (message = "Numéro incomplet : 10 chiffres attendus (ex. 418 555-1234)."): RegleChamp => (v) =>
    !v.trim() || v.replace(/\D/g, "").length >= 10 ? null : message,
};

/** Première règle en erreur d'une liste (plusieurs règles pour un même champ). */
export function toutes(...liste: RegleChamp[]): RegleChamp {
  return (v) => {
    for (const r of liste) {
      const m = r(v);
      if (m) return m;
    }
    return null;
  };
}

/** Vérifie un champ ; renvoie les erreurs mises à jour (le champ retiré s'il est correct). */
export function verifierChamp(erreurs: ErreursChamps, regle: RegleChamp | undefined, nom: string, valeur: string): ErreursChamps {
  const m = regle ? regle(valeur) : null;
  if ((erreurs[nom] ?? null) === m) return erreurs;
  const suivant = { ...erreurs };
  if (m) suivant[nom] = m;
  else delete suivant[nom];
  return suivant;
}

/** Vérifie tous les champs qui ont une règle. `lire(nom)` = valeur du champ (FormData.get, etc.). */
export function verifierTout(reglesForm: Record<string, RegleChamp>, lire: (nom: string) => unknown): ErreursChamps {
  const erreurs: ErreursChamps = {};
  for (const [nom, r] of Object.entries(reglesForm)) {
    const v = lire(nom);
    const m = r(typeof v === "string" ? v : "");
    if (m) erreurs[nom] = m;
  }
  return erreurs;
}

/** Premier champ en erreur, dans l'ordre des règles (celui qui reçoit le focus à l'envoi). */
export function premierEnErreur(reglesForm: Record<string, RegleChamp>, erreurs: ErreursChamps): string | null {
  return Object.keys(reglesForm).find((nom) => erreurs[nom]) ?? null;
}

/**
 * L11-10 (côté serveur) : erreurs par champ d'une validation zod (`parsed.error.issues`), pour `champs` du résultat
 * d'une action. Premier message par champ (1er élément du chemin) ; les problèmes sans chemin sont ignorés (ils restent
 * dans `error`). Sans dépendance à zod : seuls `path` et `message` sont lus.
 */
export function champsDesProblemes(problemes: readonly { path: readonly (string | number)[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of problemes) {
    const nom = p.path[0];
    if (nom === undefined || nom === "") continue;
    const cle = String(nom);
    if (!(cle in out)) out[cle] = p.message;
  }
  return out;
}

/** Erreurs du serveur ajoutées à celles du formulaire (le serveur l'emporte pour un même champ). */
export function fusionnerErreurs(avant: ErreursChamps, serveur: Record<string, string> | null | undefined): ErreursChamps {
  return serveur && Object.keys(serveur).length ? { ...avant, ...serveur } : avant;
}
