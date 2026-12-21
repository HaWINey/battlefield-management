"use client";

/**
 * Onglet « Ménage » du scanner : reçus archivés qui n'ont donné aucune dépense, et dépenses des 90 derniers jours sans
 * reçu. « Joindre un reçu » rattache un reçu archivé à une dépense après coup.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FileText, Link2, Loader2, Paperclip, RefreshCw } from "lucide-react";
import { formatCAD, formatDateTime, formatJour } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { EtatVide } from "@/components/ui/etat-vide";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { joindreRecu, menageScanner } from "./actions";

type Menage = Awaited<ReturnType<typeof menageScanner>>;

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function MenageScanner() {
  const [donnees, setDonnees] = useState<Menage | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [choix, setChoix] = useState<Record<string, string>>({});
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreurJoindre, setErreurJoindre] = useState<{ id: string; message: string } | null>(null);

  async function charger() {
    setChargement(true);
    setErreur(null);
    try {
      const r = await menageScanner();
      if (!r.ok || !Array.isArray(r.recusSansDepense)) throw new Error(r.error || "réponse inattendue du serveur");
      setDonnees(r);
    } catch (e) {
      setErreur(`Impossible de charger le ménage : ${(e as Error).message}`);
    } finally {
      setChargement(false);
    }
  }

  useEffect(() => {
    void charger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const optionsRecus = useMemo(
    () => (donnees?.recusSansDepense ?? []).map((r) => ({ valeur: r.documentId, libelle: r.nom, detail: `Archivé le ${formatDateTime(r.creeLe)}` })),
    [donnees],
  );

  async function joindre(expenseId: string) {
    const documentId = choix[expenseId];
    if (!documentId) return;
    setEnCours(expenseId);
    setErreurJoindre(null);
    try {
      const r = await joindreRecu(expenseId, documentId);
      if (!r.ok) {
        setErreurJoindre({ id: expenseId, message: r.error || "Le serveur a refusé de joindre ce reçu." });
        return;
      }
      toast.success("Reçu joint à la dépense");
      setDonnees((d) =>
        d
          ? {
              ...d,
              recusSansDepense: d.recusSansDepense.filter((x) => x.documentId !== documentId),
              depensesSansRecu: d.depensesSansRecu.filter((x) => x.id !== expenseId),
            }
          : d,
      );
    } catch (e) {
      setErreurJoindre({ id: expenseId, message: `Envoi impossible : ${(e as Error).message}` });
    } finally {
      setEnCours(null);
    }
  }

  if (chargement && !donnees) {
    return (
      <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Chargement du ménage…
      </p>
    );
  }
  if (erreur) {
    return (
      <Encadre ton="destructive" titre="Ménage indisponible">
        <p>{erreur}</p>
        <Button size="sm" variant="outline" className="mt-2" onClick={() => void charger()}>
          <RefreshCw className="h-4 w-4" /> Réessayer
        </Button>
      </Encadre>
    );
  }
  if (!donnees) return null;

  const { recusSansDepense, depensesSansRecu } = donnees;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Paperclip className="h-4 w-4 text-primary" /> Dépenses sans reçu (90 jours)
            <span className="ml-auto text-sm font-normal text-muted-foreground">{depensesSansRecu.length}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {depensesSansRecu.length === 0 ? (
            <EtatVide titre="Toutes les dépenses récentes ont leur reçu" phrase="Rien à joindre pour l'instant." icone={<Paperclip />} />
          ) : (
            <ul className="divide-y">
              {depensesSansRecu.map((d) => (
                <li key={d.id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      <Link href={`/comptabilite/depenses/${d.id}`} className="font-medium hover:underline">{d.numero}</Link>
                      <span className="block truncate text-muted-foreground">{d.fournisseur ?? "Fournisseur inconnu"} · {formatJour(d.date)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatCAD(d.total)}</span>
                  </div>
                  {recusSansDepense.length > 0 && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      {optionsRecus.length > 15 ? (
                        <ListeCherchable
                          aria-label={`Reçu à joindre à ${d.numero}`}
                          className="flex-1"
                          value={choix[d.id] ?? ""}
                          onChange={(v) => setChoix((c) => ({ ...c, [d.id]: v }))}
                          vide="Choisir un reçu archivé"
                          options={optionsRecus}
                        />
                      ) : (
                        <select
                          aria-label={`Reçu à joindre à ${d.numero}`}
                          className={selectCls}
                          value={choix[d.id] ?? ""}
                          onChange={(e) => setChoix((c) => ({ ...c, [d.id]: e.target.value }))}
                        >
                          <option value="">Choisir un reçu archivé</option>
                          {recusSansDepense.map((r) => <option key={r.documentId} value={r.documentId}>{r.nom}</option>)}
                        </select>
                      )}
                      <Button size="sm" variant="outline" disabled={!choix[d.id] || enCours === d.id} onClick={() => void joindre(d.id)} className="sm:h-10">
                        {enCours === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                        Joindre un reçu
                      </Button>
                    </div>
                  )}
                  {erreurJoindre?.id === d.id && <Encadre ton="destructive" annonce>{erreurJoindre.message}</Encadre>}
                </li>
              ))}
            </ul>
          )}
          {depensesSansRecu.length > 0 && recusSansDepense.length === 0 && (
            <p className="pt-2 text-xs text-muted-foreground">Aucun reçu archivé libre : scannez le reçu dans l&apos;onglet Reçus, puis revenez le joindre.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" /> Reçus archivés sans dépense
            <span className="ml-auto text-sm font-normal text-muted-foreground">{recusSansDepense.length}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recusSansDepense.length === 0 ? (
            <EtatVide titre="Aucun reçu orphelin" phrase="Chaque reçu archivé a sa dépense." icone={<FileText />} />
          ) : (
            <ul className="divide-y">
              {recusSansDepense.map((r) => (
                <li key={r.documentId} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0">
                    <a href={`/api/files/${r.documentId}`} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{r.nom}</a>
                    <span className="block text-xs text-muted-foreground">Archivé le {formatDateTime(r.creeLe)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
