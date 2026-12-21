import * as React from "react";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import {
  decritPar, fusionnerErreurs, idsChamp, premierEnErreur, verifierChamp, verifierTout, type ErreursChamps, type RegleChamp,
} from "@/components/ui/champ-logique";

/**
 * L11-10 / L11-12 (1re vague) : champ de formulaire accessible du CRM.
 *  - le libellé est relié au champ (htmlFor / id) ;
 *  - l'erreur s'affiche SOUS le champ, reliée par aria-describedby, avec aria-invalid sur le champ ;
 *  - texte d'aide facultatif, relié lui aussi.
 * L'enfant (Input, Textarea, <select>…) reçoit id / aria-* / bordure d'erreur : son rendu par défaut ne change pas
 * tant qu'il n'y a pas d'erreur (ui/input, ui/textarea non modifiés). Couleurs : jeton `destructive` seulement.
 *
 *   const { erreurs, surSortie, verifierAvantEnvoi, formRef } = useErreursChamps({ nom: regles.requis("Le nom est requis.") });
 *   <form ref={formRef} …>
 *     <Champ id="f-nom" libelle="Nom" requis erreur={erreurs.nom}><Input name="nom" onBlur={surSortie} /></Champ>
 */
export interface ChampProps {
  id: string;
  libelle: React.ReactNode;
  erreur?: string | null;
  aide?: React.ReactNode;
  /** Ajoute « * » (caché aux lecteurs d'écran : le champ porte déjà `required` / aria-required). */
  requis?: boolean;
  className?: string;
  children: React.ReactElement;
}

export function Champ({ id, libelle, erreur, aide, requis, className, children }: ChampProps) {
  const ids = idsChamp(id);
  const p = children.props as { className?: string; "aria-describedby"?: string; required?: boolean };
  const enfant = React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
    id,
    "aria-invalid": erreur ? true : undefined,
    "aria-required": requis && !p.required ? true : undefined,
    "aria-describedby": decritPar(id, { erreur: !!erreur, aide: !!aide, existant: p["aria-describedby"] }),
    className: cn(p.className, erreur && "border-destructive focus-visible:ring-destructive"),
  });
  return (
    <div className={cn("space-y-1", className)} data-champ={id}>
      <Label htmlFor={id}>
        {libelle}
        {requis && <span aria-hidden="true"> *</span>}
      </Label>
      {enfant}
      {aide && <p id={ids.aide} className="text-xs text-muted-foreground">{aide}</p>}
      {erreur && <MessageErreurChamp id={ids.erreur}>{erreur}</MessageErreurChamp>}
    </div>
  );
}

/** Message d'erreur sous un champ (pour un champ qu'on ne peut pas envelopper dans <Champ>). */
export function MessageErreurChamp({ id, children }: { id: string; children: React.ReactNode }) {
  return <p id={id} className="text-xs font-medium text-destructive">{children}</p>;
}

/**
 * Erreurs d'un formulaire non contrôlé (composant client). `surSortie` = onBlur d'un champ (vérifie ce champ,
 * par son `name`) ; `verifierAvantEnvoi(fd)` vérifie tout, met le focus sur le 1er champ fautif et renvoie false
 * s'il y a une erreur (ne pas envoyer).
 */
export function useErreursChamps(reglesForm: Record<string, RegleChamp>) {
  const [erreurs, setErreurs] = React.useState<ErreursChamps>({});
  const formRef = React.useRef<HTMLFormElement>(null);
  const surSortie = React.useCallback(
    (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      const { name, value } = e.currentTarget;
      setErreurs((avant) => verifierChamp(avant, reglesForm[name], name, value));
    },
    [reglesForm],
  );
  const verifierAvantEnvoi = React.useCallback(
    (fd: FormData) => {
      const trouvees = verifierTout(reglesForm, (nom) => fd.get(nom));
      setErreurs(trouvees);
      const premier = premierEnErreur(reglesForm, trouvees);
      if (premier) {
        const el = formRef.current?.elements.namedItem(premier);
        if (el && "focus" in el && typeof el.focus === "function") el.focus();
        return false;
      }
      return true;
    },
    [reglesForm],
  );
  /**
   * Erreurs par champ renvoyées par l'action (`res.champs`, L11-10) : affichées sous leurs champs, focus sur le 1er
   * dans l'ordre du formulaire. Renvoie true s'il y en avait (sinon, afficher `res.error` comme avant).
   */
  const appliquerErreursServeur = React.useCallback((champs: Record<string, string> | null | undefined) => {
    if (!champs || !Object.keys(champs).length) return false;
    setErreurs((avant) => fusionnerErreurs(avant, champs));
    const el = Array.from(formRef.current?.elements ?? []).find((e) => (e as HTMLInputElement).name in champs) as HTMLElement | undefined;
    el?.focus?.();
    return true;
  }, []);
  return { erreurs, surSortie, verifierAvantEnvoi, appliquerErreursServeur, formRef, viderErreurs: () => setErreurs({}) };
}
