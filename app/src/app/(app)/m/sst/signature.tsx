"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CadreSignature, usePadSignature } from "@/app/partenaire/pad-signature";
import { sstNoteAjouter, sstSigner } from "./actions";
import { sstEnqueteSigner } from "@/app/(app)/sante-securite/actions";

type Resultat = { ok: boolean; error?: string };

/** Signature d'une entrée du registre (travailleur) ou d'une enquête (enquêteur) : nom écrit + trait au doigt. */
export function SignatureSst({ cible, id, nomParDefaut, texte }: { cible: "entree" | "enquete"; id: string; nomParDefaut: string; texte: string }) {
  const router = useRouter();
  const pad = usePadSignature();
  const [nom, setNom] = useState(nomParDefaut);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function signer() {
    setErreur(null);
    if (!pad.encre) return setErreur("Signe dans le cadre.");
    const image = pad.png();
    demarrer(async () => {
      const r: Resultat = cible === "entree" ? await sstSigner(id, nom, image) : await sstEnqueteSigner(id, nom, image);
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      router.refresh();
    });
  }

  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="text-base font-semibold">Signature</h2>
      <p className="text-sm text-muted-foreground">{texte}</p>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Nom</span>
        <Input className="h-12 text-base" value={nom} onChange={(e) => setNom(e.target.value)} />
      </label>
      <CadreSignature pad={pad} invite="Signe ici avec ton doigt" />
      {erreur ? <p role="alert" className="text-sm font-medium text-destructive">{erreur}</p> : null}
      <Button type="button" size="lg" className="h-14 w-full text-base" disabled={enCours || !nom.trim()} onClick={signer}>
        {enCours ? "Signature…" : "Signer"}
      </Button>
    </section>
  );
}

/** Note de correction datée (seule correction possible après signature). */
export function NoteCorrection({ id }: { id: string }) {
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <div className="space-y-2">
      <Textarea rows={3} className="text-base" placeholder="Ce qui doit être corrigé ou ajouté" value={texte} onChange={(e) => setTexte(e.target.value)} />
      {erreur ? <p role="alert" className="text-sm font-medium text-destructive">{erreur}</p> : null}
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full"
        disabled={enCours || !texte.trim()}
        onClick={() =>
          demarrer(async () => {
            setErreur(null);
            const r: Resultat = await sstNoteAjouter(id, texte);
            if (!r.ok) return setErreur(r.error ?? "Erreur");
            setTexte("");
            router.refresh();
          })
        }
      >
        {enCours ? "Ajout…" : "Ajouter la note de correction"}
      </Button>
    </div>
  );
}
