"use client";

/**
 * Socle de design : fenêtre de confirmation du CRM, à la place de window.confirm() (boîte grise du navigateur,
 * sans mode sombre, bloquée dans certains navigateurs).
 *
 *   if (!(await confirmer("Supprimer cette dépense ? Son écriture sera contrepassée."))) return;
 *   confirmer({ titre, message, action: "Remplacer", destructif: true })
 *
 * Avec un simple texte : la 1re phrase (jusqu'au « ? » ou au saut de ligne double) devient le titre, le reste
 * l'explication ; le verbe du début donne le bouton (« Supprimer », « Envoyer »…) ; les verbes qui retirent ou
 * coupent quelque chose donnent un bouton rouge, et le focus va alors sur « Annuler ».
 * Échap, clic dehors ou « Annuler » = false. <HoteConfirmation /> est monté une fois dans app/layout.tsx.
 *
 * L3-09 — à la place de window.prompt() / repli de copie :
 *   const n = await demander({ titre: "Relance dans combien de jours ?", valeur: "60", type: "nombre" }); // null = annulé
 *   await montrerACopier("Copiez le lien", url); // presse-papiers refusé : champ sélectionné à copier à la main
 */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attributsChamp, optionsConfirmation, optionsDemande, type OptionsConfirmation, type OptionsDemande, type OptionsDemandeResolues, type OptionsResolues } from "./confirmation-texte";

export type { OptionsConfirmation, OptionsDemande } from "./confirmation-texte";

type Demande = OptionsResolues & { resoudre: (ok: boolean) => void };
type DemandeChamp = OptionsDemandeResolues & { cle: number; resoudre: (valeur: string | null) => void };
let compteurDemandes = 0;

let hote: ((d: Demande) => void) | null = null;
let hoteChamp: ((d: DemandeChamp) => void) | null = null;

/** Fenêtre du CRM avec un champ (remplace window.prompt) : la valeur saisie, ou null si on annule (Échap, clic dehors). */
export function demander(o: OptionsDemande): Promise<string | null> {
  const opts = optionsDemande(o);
  if (!hoteChamp) {
    // Filet : hôte absent (page hors layout) → boîte du navigateur, comme avant.
    if (typeof window === "undefined") return Promise.resolve(null);
    return Promise.resolve(window.prompt([opts.titre, opts.libelle].filter(Boolean).join("\n"), opts.valeur));
  }
  const ouvrir = hoteChamp;
  return new Promise((resoudre) => ouvrir({ ...opts, cle: ++compteurDemandes, resoudre }));
}

/** Repli de copie (presse-papiers refusé) : petite fenêtre avec le texte sélectionné, à copier à la main. */
export async function montrerACopier(titre: string, texte: string): Promise<void> {
  await demander({ titre, valeur: texte, aCopier: true });
}

export function confirmer(o: string | OptionsConfirmation): Promise<boolean> {
  const opts = optionsConfirmation(o);
  if (!hote) {
    // Filet : hôte absent (page hors layout) → boîte du navigateur, comme avant.
    const texte = [opts.titre, typeof opts.message === "string" ? opts.message : ""].filter(Boolean).join("\n\n");
    return Promise.resolve(typeof window !== "undefined" && window.confirm(texte));
  }
  const ouvrir = hote;
  return new Promise((resoudre) => ouvrir({ ...opts, resoudre }));
}

export function HoteConfirmation() {
  const [file, setFile] = React.useState<Demande[]>([]);
  const courante = file[0];

  React.useEffect(() => {
    hote = (d) => setFile((f) => [...f, d]);
    return () => { hote = null; };
  }, []);

  const fermer = React.useCallback((ok: boolean) => {
    setFile((f) => {
      f[0]?.resoudre(ok);
      return f.slice(1);
    });
  }, []);

  return (
    <>
    <Dialog open={!!courante} onOpenChange={(o) => { if (!o) fermer(false); }}>
      {courante && (
        <DialogContent
          className="max-w-md"
          data-confirmation
          onOpenAutoFocus={(e) => {
            // Bouton rouge : le focus part sur « Annuler » (Entrée par réflexe ne supprime rien).
            e.preventDefault();
            const cible = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLButtonElement>(courante.destructif ? "[data-confirmation-annuler]" : "[data-confirmation-ok]");
            cible?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle className="leading-snug">{courante.titre}</DialogTitle>
            {courante.message ? (
              <DialogDescription asChild>
                <div className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{courante.message}</div>
              </DialogDescription>
            ) : (
              <DialogDescription className="sr-only">Confirmer l'action</DialogDescription>
            )}
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" data-confirmation-annuler onClick={() => fermer(false)}>{courante.annuler}</Button>
            <Button variant={courante.destructif ? "destructive" : "default"} data-confirmation-ok onClick={() => fermer(true)}>{courante.action}</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
    <HoteDemande />
    </>
  );
}

/** Fenêtre « demander » (L3-09), file d'attente à part : une seule fenêtre à la fois. */
function HoteDemande() {
  const [file, setFile] = React.useState<DemandeChamp[]>([]);
  const courante = file[0];

  React.useEffect(() => {
    hoteChamp = (d) => setFile((f) => [...f, d]);
    return () => { hoteChamp = null; };
  }, []);

  const fermer = React.useCallback((v: string | null) => {
    setFile((f) => {
      f[0]?.resoudre(v);
      return f.slice(1);
    });
  }, []);

  return (
    <Dialog open={!!courante} onOpenChange={(o) => { if (!o) fermer(null); }}>
      {courante && <FenetreChamp key={courante.cle} demande={courante} fermer={fermer} />}
    </Dialog>
  );
}

function FenetreChamp({ demande, fermer }: { demande: DemandeChamp; fermer: (v: string | null) => void }) {
  // Valeur de départ lue au montage : le champ est déjà rempli quand le focus le sélectionne.
  const [valeur, setValeur] = React.useState(demande.valeur);
  const champ = React.useRef<HTMLInputElement>(null);
  const id = React.useId();
  const attributs = attributsChamp(demande.type);
  return (
    <DialogContent
      className="max-w-md"
      data-demande
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        champ.current?.focus();
        champ.current?.select();
      }}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          fermer(demande.aCopier ? null : valeur);
        }}
      >
        <DialogHeader>
          <DialogTitle className="leading-snug">{demande.titre}</DialogTitle>
          <DialogDescription className={demande.aide ? "text-sm text-muted-foreground" : "sr-only"}>
            {demande.aide ?? demande.libelle ?? demande.titre}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          {demande.libelle ? <Label htmlFor={id}>{demande.libelle}</Label> : null}
          <Input
            ref={champ}
            id={id}
            type={attributs.type}
            inputMode={attributs.inputMode}
            value={valeur}
            readOnly={demande.aCopier}
            aria-label={demande.libelle ? undefined : demande.titre}
            onChange={(e) => setValeur(e.target.value)}
            onFocus={demande.aCopier ? (e) => e.currentTarget.select() : undefined}
            data-demande-champ
          />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          {demande.aCopier ? null : (
            <Button type="button" variant="outline" data-demande-annuler onClick={() => fermer(null)}>{demande.annuler}</Button>
          )}
          <Button type="submit" data-demande-ok>{demande.action}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
