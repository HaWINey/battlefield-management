"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { enregistrerPagesMasquees } from "@/lib/actions/menu";

interface Page {
  href: string;
  label: string;
  group?: string;
}

/** Cases à cocher des pages du menu : enregistrées à chaque clic, la barre latérale suit aussitôt. */
export function ChoixPagesMenu({ pages, cachees: initiales }: { pages: Page[]; cachees: string[] }) {
  const router = useRouter();
  const [cachees, setCachees] = useState<string[]>(initiales);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const enregistrer = (suivantes: string[]) => {
    const avant = cachees;
    setCachees(suivantes);
    setErreur(null);
    demarrer(async () => {
      const r = await enregistrerPagesMasquees(suivantes);
      if (!r.ok) {
        setCachees(avant);
        setErreur(r.error ?? "Enregistrement impossible");
        return;
      }
      router.refresh();
    });
  };

  const basculer = (href: string, visible: boolean) =>
    enregistrer(visible ? cachees.filter((h) => h !== href) : [...cachees, href]);

  let dernierGroupe: string | undefined;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Pages du menu</h2>
        <p className="text-sm text-muted-foreground">
          Cochez les pages à afficher dans votre barre latérale. Une page décochée reste accessible par la recherche (⌘K) ou
          un lien ; ce choix ne vaut que pour votre compte.
        </p>
      </div>
      <div className="rounded-lg border">
        {pages.map((p) => {
          const titre = p.group !== dernierGroupe && p.group ? p.group : null;
          dernierGroupe = p.group;
          const visible = !cachees.includes(p.href);
          return (
            <div key={p.href}>
              {titre && <p className="border-t px-4 pb-1 pt-3 text-2xs font-semibold uppercase tracking-widest text-muted-foreground/60">{titre}</p>}
              <label className="flex cursor-pointer items-center gap-3 border-t px-4 py-3 first:border-t-0 hover:bg-muted/50">
                <Checkbox checked={visible} onCheckedChange={(v) => basculer(p.href, v === true)} disabled={enCours} />
                <span className={visible ? "text-sm" : "text-sm text-muted-foreground line-through"}>{p.label}</span>
              </label>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={enCours || cachees.length === 0} onClick={() => enregistrer([])}>
          Tout afficher
        </Button>
        <span className="text-xs text-muted-foreground">
          {enCours ? "Enregistrement…" : `${pages.length - pages.filter((p) => cachees.includes(p.href)).length} / ${pages.length} pages affichées`}
        </span>
        {erreur && <span className="text-xs text-destructive">{erreur}</span>}
      </div>
    </div>
  );
}
