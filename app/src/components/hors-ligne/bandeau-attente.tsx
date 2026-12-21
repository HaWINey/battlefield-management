"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { phraseBandeau } from "@/lib/hors-ligne/terrain";
import { useInstallee } from "@/components/pap/terrain/hooks";
import { useFileTerrain } from "./use-file-terrain";
import { confirmer } from "@/components/ui/confirmation";

const LIBELLES_GENRE: Record<string, string> = {
  pointage: "Pointage", rapport: "Rapport", imprevu: "Imprévu", deficience: "Déficience",
  inspection: "Inspection", billet: "Billet", photo: "Photo", note: "Note",
};
const DUREE_TOUT_ENVOYE_MS = 5_000;
const CLE_CONSEIL_IOS = "terrain-hors-ligne:conseil-ios-vu";

/**
 * Lot 5 (L5-01) — bandeau de la file du terrain, en haut des écrans /m/* :
 *   « Hors ligne : 2 photos et 1 pointage en attente d'envoi. Rien n'est perdu… » + « Envoyer maintenant » ;
 *   « Tout est envoyé » quelques secondes après un vidage complet ; une ligne par envoi refusé (Réessayer / Écarter).
 * Rien en attente : rien d'affiché. Seuls des décomptes et des messages d'erreur sont montrés, jamais la charge.
 */
export function BandeauAttente({ className }: { className?: string }) {
  const f = useFileTerrain();
  const { installee, ios } = useInstallee();
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [conseilVu, setConseilVu] = useState(true);

  useEffect(() => {
    try { setConseilVu(localStorage.getItem(CLE_CONSEIL_IOS) === "1"); } catch { /* stockage refusé : pas de conseil */ }
  }, []);
  // « Tout est envoyé » : visible quelques secondes, puis le bandeau disparaît.
  useEffect(() => {
    if (!f.toutEnvoyeLe) return;
    setMaintenant(Date.now());
    const t = setTimeout(() => setMaintenant(Date.now()), DUREE_TOUT_ENVOYE_MS + 50);
    return () => clearTimeout(t);
  }, [f.toutEnvoyeLe]);

  const toutEnvoye = f.total === 0 && f.toutEnvoyeLe !== null && maintenant - f.toutEnvoyeLe < DUREE_TOUT_ENVOYE_MS;
  const conseilIos = ios && installee === false && !conseilVu && f.total > 0;
  if (f.total === 0 && f.abandonnes.length === 0 && !toutEnvoye) return null;

  const fermerConseil = () => {
    setConseilVu(true);
    try { localStorage.setItem(CLE_CONSEIL_IOS, "1"); } catch { /* rien */ }
  };
  const ecarter = (cle: string) => {
    void confirmer("Écarter cet envoi ? Il sera effacé du téléphone et ne partira jamais.").then((ok) => { if (ok) void f.ecarter(cle); });
  };

  return (
    <div data-file-terrain={f.enLigne ? (f.total ? "attente" : "ok") : "hors-ligne"} role="status" aria-live="polite" className={cn("space-y-1", className)}>
      {f.total > 0 && (
        <div className={cn("flex min-h-12 items-center gap-2 rounded-xl border px-3 py-2 text-sm",
          f.enLigne ? "border-border bg-muted/40 text-foreground" : "border-warning-bord bg-warning-doux text-foreground")}>
          {f.enLigne
            ? (f.envoiEnCours ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" /> : <RefreshCw className="h-5 w-5 shrink-0 text-primary" />)
            : <CloudOff className="h-5 w-5 shrink-0 text-warning" />}
          <p className="min-w-0 flex-1">
            {!f.enLigne && <strong>Hors ligne : </strong>}
            <strong>{phraseBandeau(f.phrase, f.total)}</strong>.{" "}
            {f.persistant ? "Rien n'est perdu : tout part au retour du réseau." : "Garde cette page ouverte : ce téléphone ne peut pas garder les envois si elle se ferme."}
          </p>
          {f.enLigne && (
            <Button type="button" variant="outline" className="h-11 shrink-0" disabled={f.envoiEnCours} data-file-terrain-envoyer onClick={() => void f.viderMaintenant()}>
              {f.envoiEnCours ? "Envoi…" : "Envoyer maintenant"}
            </Button>
          )}
        </div>
      )}
      {toutEnvoye && (
        <div data-file-terrain-tout-envoye className="flex min-h-12 items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />
          <p className="min-w-0 flex-1">Tout est envoyé.</p>
        </div>
      )}
      {conseilIos && (
        <div className="flex min-h-12 items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm">
          <p className="min-w-0 flex-1">Ajoute l&apos;appli à l&apos;écran d&apos;accueil (Partager → « Sur l&apos;écran d&apos;accueil ») pour qu&apos;iPhone garde tes envois.</p>
          <Button type="button" variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label="Fermer" onClick={fermerConseil}><X className="h-5 w-5" /></Button>
        </div>
      )}
      {f.abandonnes.length > 0 && (
        <details className="rounded-xl border border-destructive-bord bg-destructive-doux px-3 py-2 text-sm" data-file-terrain-abandons>
          <summary className="flex min-h-8 cursor-pointer items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            {f.abandonnes.length} envoi{f.abandonnes.length > 1 ? "s" : ""} refusé{f.abandonnes.length > 1 ? "s" : ""} par le serveur
          </summary>
          <ul className="mt-2 space-y-2">
            {f.abandonnes.map((a) => (
              <li key={a.cle} data-file-terrain-abandon={a.cle} className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-destructive">
                  {LIBELLES_GENRE[a.genre] ?? "Envoi"} du {new Date(a.ajouteLe).toLocaleString("fr-CA", { dateStyle: "short", timeStyle: "short" })} : {a.derniereErreur ?? "erreur inconnue"}
                </p>
                <Button type="button" variant="outline" className="h-11" onClick={() => void f.reessayer(a.cle)}>Réessayer</Button>
                <Button type="button" variant="ghost" className="h-11" onClick={() => ecarter(a.cle)}>Écarter</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
