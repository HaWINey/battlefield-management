"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ModuleCatalogue } from "@/lib/fabricants/types";
import type { RefFiniMilmonde } from "@/lib/fabricants/milmonde/traduire";
import { installerFabricantAction, modifierModuleFabricantAction, modifierRefFiniAction } from "./actions";

const champ = "h-8 w-16 rounded border border-input bg-background px-1 text-right text-xs";

export function BoutonInstaller({ cle }: { cle: string }) {
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="sm"
      disabled={enCours}
      onClick={() =>
        demarrer(async () => {
          const r = await installerFabricantAction(cle);
          if (r.ok) toast.success(`Fabricant ${cle} installé`);
          else toast.error(r.error ?? "Erreur");
          router.refresh();
        })
      }
    >
      {enCours ? "Installation…" : `Installer ${cle}`}
    </Button>
  );
}

type Ligne = ModuleCatalogue & { notes: string[]; id: string };
const txt = (p: [number, number] | null) => (p ? [String(p[0]), String(p[1])] : ["", ""]);
const lire = (a: string, b: string): [number, number] | null => (a.trim() && b.trim() ? [Number(a.replace(",", ".")), Number(b.replace(",", "."))] : null);

function LigneModule({ cle, m }: { cle: string; m: Ligne }) {
  const [v, setV] = useState({ l: txt(m.largeur), h: txt(m.hauteur), p: txt(m.profondeur) });
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const sauver = (valide?: boolean) =>
    demarrer(async () => {
      const r = await modifierModuleFabricantAction(cle, m.code, { largeur: lire(...(v.l as [string, string])), hauteur: lire(...(v.h as [string, string])), profondeur: lire(...(v.p as [string, string])), ...(valide !== undefined ? { valide } : {}) });
      if (r.ok) toast.success(`${m.code} enregistré`);
      else toast.error(r.error ?? "Erreur");
      router.refresh();
    });
  const plage = (k: "l" | "h" | "p") => (
    <span className="inline-flex items-center gap-1">
      <input className={champ} value={v[k][0]} onChange={(e) => setV({ ...v, [k]: [e.target.value, v[k][1]] })} aria-label="min" />
      –
      <input className={champ} value={v[k][1]} onChange={(e) => setV({ ...v, [k]: [v[k][0], e.target.value] })} aria-label="max" />
    </span>
  );
  return (
    <tr className="border-t align-middle">
      <td className="p-2 font-mono text-xs font-semibold">{m.code}</td>
      <td className="p-2 text-xs">{m.nom}<div className="text-muted-foreground">{m.categorie}{m.notes[0] ? ` · ${m.notes[0]}` : ""}</div></td>
      <td className="p-2">{plage("l")}</td>
      <td className="p-2">{plage("h")}</td>
      <td className="p-2">{plage("p")}</td>
      <td className="p-2 text-center text-xs">{m.pageSpecBook ?? "—"}</td>
      <td className="p-2">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => sauver()}>Enregistrer</Button>
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={!!m.valide} disabled={enCours} onChange={(e) => sauver(e.target.checked)} /> validé
          </label>
        </div>
      </td>
    </tr>
  );
}

export function CatalogueEditable({ cle, modules }: { cle: string; modules: Ligne[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-2">Code</th><th className="p-2">Nom</th><th className="p-2">Largeur (po)</th><th className="p-2">Hauteur (po)</th><th className="p-2">Profondeur (po)</th><th className="p-2">Page</th><th className="p-2" />
          </tr>
        </thead>
        <tbody>{modules.map((m) => <LigneModule key={m.code} cle={cle} m={m} />)}</tbody>
      </table>
    </div>
  );
}

const CHAMPS_REF: { k: keyof RefFiniMilmonde; libelle: string; exemple: string }[] = [
  { k: "modele", libelle: "Modèle de porte", exemple: "Shaker 2 pièces (Howse)" },
  { k: "materiau", libelle: "Matériau", exemple: "MDF" },
  { k: "couleur", libelle: "Couleur", exemple: "H2O-BC-502" },
  { k: "finition", libelle: "Finition", exemple: "Basecoat" },
  { k: "lustre", libelle: "Lustre", exemple: "10%" },
];

function FiniRef({ cleFabricant, f }: { cleFabricant: string; f: { cle: string; nom: string; ref: RefFiniMilmonde | null } }) {
  const [v, setV] = useState<RefFiniMilmonde>(f.ref ?? {});
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3">
      <p className="text-sm font-medium">{f.nom} {f.ref ? null : <span className="ml-2 rounded bg-warning-doux px-2 py-0.5 text-xs text-warning">à traduire</span>}</p>
      <div className="flex flex-wrap gap-2">
        {CHAMPS_REF.map((c) => (
          <label key={c.k} className="flex flex-col text-xs text-muted-foreground">
            {c.libelle}
            <input className="h-8 w-44 rounded border border-input bg-background px-2 text-sm text-foreground" placeholder={c.exemple} value={v[c.k] ?? ""} onChange={(e) => setV({ ...v, [c.k]: e.target.value || undefined })} />
          </label>
        ))}
        <Button
          size="sm"
          className="self-end"
          disabled={enCours}
          onClick={() =>
            demarrer(async () => {
              const vide = !Object.values(v).some(Boolean);
              const r = await modifierRefFiniAction(f.cle, cleFabricant, vide ? null : v);
              if (r.ok) toast.success(`${f.nom} enregistré`);
              else toast.error(r.error ?? "Erreur");
              router.refresh();
            })
          }
        >
          Enregistrer
        </Button>
      </div>
    </div>
  );
}

export function FinisRefs({ cleFabricant, finis }: { cleFabricant: string; finis: { cle: string; nom: string; ref: RefFiniMilmonde | null }[] }) {
  if (!finis.length) return <p className="text-sm text-muted-foreground">Aucun fini d&apos;armoires au catalogue.</p>;
  return <div className="space-y-2">{finis.map((f) => <FiniRef key={f.cle} cleFabricant={cleFabricant} f={f} />)}</div>;
}
