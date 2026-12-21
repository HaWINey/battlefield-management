"use client";

/**
 * Fiche « installé » (J1) et portfolio (J3) sur la fiche projet (équipe seulement). Les données arrivent du serveur
 * (apres-vente-projet.tsx) ; les boutons appellent les actions du configurateur (même logique que le MCP).
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardCheck, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FicheInstalle, PosteInstalle } from "@/lib/configurateur-3d/installe";
import type { Portfolio } from "@/lib/configurateur-3d/portfolio";
import { installeFigerAction, installeModifierAction, portfolioPermissionAction, portfolioPreparerAction } from "@/app/(app)/configurateurs/actions";

const jour = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { timeZone: "America/Toronto" }) : "");

function useFaire() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const faire = (f: () => Promise<{ ok: boolean; error?: string; message?: string }>, succes: string) =>
    demarrer(async () => {
      const r = await f();
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else { toast.success(r.message ?? succes); router.refresh(); }
    });
  return { enCours, faire };
}

function LignePoste({ projectId, configurateurId, p, peutModifier }: { projectId: string; configurateurId: string; p: PosteInstalle; peutModifier: boolean }) {
  const [edition, setEdition] = useState(false);
  const [v, setV] = useState({ lot: p.lot ?? "", code: p.code ?? "", fournisseur: p.fournisseur ?? "", note: p.note ?? "" });
  const { enCours, faire } = useFaire();
  const precisions = [p.format, p.pose ? `pose ${p.pose}` : null, p.joint ? `joint ${p.joint}` : null, ...p.autres].filter(Boolean).join(", ");
  return (
    <tr className="border-t align-top" data-poste-installe={p.cle}>
      <td className="py-1.5 pr-2 font-medium">{p.poste}</td>
      <td className="py-1.5 pr-2">
        <span className="inline-flex items-center gap-1.5">
          {p.couleurHex && <span className="inline-block h-3 w-3 rounded-sm border" style={{ background: p.couleurHex }} />}
          {p.fini ?? "—"}
        </span>
        {p.produit && p.produit !== p.fini && <span className="block text-xs text-muted-foreground">{p.produit}</span>}
        {precisions && <span className="block text-xs text-muted-foreground">{precisions}</span>}
      </td>
      <td className="py-1.5 pr-2 text-xs">
        {edition ? (
          <div className="grid gap-1">
            {(["fournisseur", "lot", "code", "note"] as const).map((k) => (
              <input key={k} className="h-7 rounded border bg-background px-1.5" placeholder={k === "code" ? "code du produit" : k} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
            ))}
            <div className="flex gap-1">
              <Button size="sm" className="h-7" disabled={enCours} onClick={() => faire(async () => { const r = await installeModifierAction(projectId, configurateurId, p.cle, v); if (r.ok) setEdition(false); return r; }, "Poste complété.")}>OK</Button>
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setEdition(false)}>Annuler</Button>
            </div>
          </div>
        ) : (
          <>
            {p.fournisseur ?? <span className="text-muted-foreground">fournisseur ?</span>}
            {p.lot && <span className="block">lot {p.lot}</span>}
            {p.code && <span className="block">code {p.code}</span>}
            {p.achat && <span className="block text-muted-foreground">{p.achat.statut === "RECU" ? `reçu ${p.achat.recuLe ?? ""}` : p.achat.statut.toLowerCase().replace("_", " ")}</span>}
            {p.note && <span className="block italic">{p.note}</span>}
            {peutModifier && <button type="button" className="block text-primary hover:underline" onClick={() => setEdition(true)}>compléter</button>}
          </>
        )}
      </td>
      <td className="py-1.5 text-xs">
        {p.garantie ? <>{p.garantie.travaux}<span className="block text-muted-foreground">{p.garantie.expiration ? `jusqu'au ${p.garantie.expiration}` : "commence à la fin des travaux"}</span></> : <span className="text-muted-foreground">—</span>}
      </td>
    </tr>
  );
}

export function FicheInstalleCarte({ projectId, fiche, peutModifier }: { projectId: string; fiche: FicheInstalle | null; peutModifier: boolean }) {
  const { enCours, faire } = useFaire();
  return (
    <div className="rounded-lg border bg-card p-4" data-fiche-installe>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold"><ClipboardCheck className="h-4 w-4 text-primary" /> Fiche « installé »</p>
        {peutModifier && (
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => installeFigerAction(projectId), "Fiche « installé » figée.")}>
            {fiche ? "Mettre à jour" : "Figer la fiche installé"}
          </Button>
        )}
      </div>
      {!fiche ? (
        <p className="text-sm text-muted-foreground">Figée toute seule quand le projet passe à « Terminé » : produits, couleurs, formats, fournisseurs, lots et garanties de ce qui a été posé.</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-muted-foreground">Figée le {jour(fiche.figeeLe)} par {fiche.par}. Interne : pour une retouche, un carreau à remplacer ou un appel de service.</p>
          {fiche.pieces.map((piece) => (
            <div key={piece.configurateurId} className="mb-3 overflow-x-auto">
              <p className="mb-1 text-sm font-medium">{piece.titre} <span className="text-xs font-normal text-muted-foreground">(version {piece.version}{piece.source ? `, ${piece.source}` : ""})</span></p>
              <table className="w-full min-w-[36rem] text-sm">
                <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-1 pr-2 font-medium">Poste</th><th className="pb-1 pr-2 font-medium">Produit / fini</th><th className="pb-1 pr-2 font-medium">Fournisseur, lot</th><th className="pb-1 font-medium">Garantie</th></tr></thead>
                <tbody>{piece.postes.map((p) => <LignePoste key={p.cle} projectId={projectId} configurateurId={piece.configurateurId} p={p} peutModifier={peutModifier} />)}</tbody>
              </table>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function PortfolioEquipe({ projectId, portfolio, documents, peutModifier }: { projectId: string; portfolio: Portfolio; documents: { id: string; nom: string }[]; peutModifier: boolean }) {
  const { enCours, faire } = useFaire();
  const perm = portfolio.permission;
  return (
    <div className="rounded-lg border bg-card p-4 text-sm" data-portfolio-equipe>
      <p className="mb-2 flex items-center gap-2 font-semibold"><Images className="h-4 w-4 text-primary" /> Portfolio</p>
      <p>
        {perm?.permis ? <>Permission <strong>donnée</strong> {perm.par === "CLIENT" ? "par le client (page de suivi)" : `(notée par ${perm.nom ?? "l'équipe"})`} le {jour(perm.le)}.</>
          : perm ? <>Permission <strong>retirée</strong> le {jour(perm.le)}.</> : <>Pas encore de permission : le client coche la case sur sa page de suivi.</>}
      </p>
      {portfolio.lot && (
        <div className="mt-2">
          <p className="text-xs text-muted-foreground">Lot préparé le {jour(portfolio.lot.prepareLe)} (dossier « Portfolio » du projet). Rien n&apos;est publié : « Envoyer vers Postiz » sur chaque fichier.</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {documents.map((d) => <li key={d.id}><a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{d.nom}</a></li>)}
          </ul>
          {portfolio.lot.manques.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-warning">{portfolio.lot.manques.map((m) => <li key={m}>{m}</li>)}</ul>}
        </div>
      )}
      {portfolio.enCours && <p className="mt-2 text-xs text-muted-foreground">Préparation en cours (image réaliste sur la carte du serveur)…</p>}
      {peutModifier && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" disabled={enCours || !perm?.permis} onClick={() => faire(() => portfolioPreparerAction(projectId), "Préparation lancée.")}>
            {portfolio.lot ? "Refaire le lot avant / 3D / après" : "Préparer le lot avant / 3D / après"}
          </Button>
          <Button size="sm" variant="ghost" disabled={enCours} onClick={() => faire(() => portfolioPermissionAction(projectId, !perm?.permis), perm?.permis ? "Permission retirée." : "Permission notée.")}>
            {perm?.permis ? "Retirer la permission" : "Noter l'accord du client"}
          </Button>
        </div>
      )}
    </div>
  );
}
